import type { BasicsReport, ItemId } from "../basics";
import { SURFACE_LABEL, type Surface } from "./attack";
import type { Detections } from "./detect";
import type { Recon } from "./recon";
import type { ThreatIntel } from "./threat-intel";

/**
 * Station four: what do I fix first?
 *
 * The basics check already ranks this machine's weak points in general. Here they are ranked against
 * one report: a weak point the report's techniques actually use goes up, one they do not use stays
 * where it was. Every row says why it stands where it does, and a reading that could not be taken is
 * listed as unread. It is never counted as low risk.
 */

export type Factors = {
  /** 1 to 3: what is lost if it goes wrong. */
  impact: 1 | 2 | 3;
  /** 1 to 3: how easily it is reached. */
  likelihood: 1 | 2 | 3;
  /** The report describes a technique that uses this. */
  usedByThreat: boolean;
  /** It can be reached from beyond this machine. */
  reachable: boolean;
  /** It lies on a path the recon station rated high. */
  onHighPath: boolean;
};
export type Risk = { rank: number; title: string; score: number; factors: Factors; affected: string; why: string; fix: string; techniques: string[] };
export type Verdict = "significantly-exposed" | "exposed" | "nothing-found" | "could-not-be-read";
export type Posture = { verdict: Verdict; risks: Risk[]; unread: string[]; relevance: string; summary: string };

export const VERDICT_LABEL: Record<Verdict, string> = {
  "significantly-exposed": "显著暴露",
  exposed: "暴露",
  "nothing-found": "按读到的没有发现暴露",
  "could-not-be-read": "读不到，下不了结论",
};

/** Which of the check's items speaks for which surface. */
const ITEM_SURFACES: Partial<Record<ItemId, Surface[]>> = {
  exposure: ["listener", "web-listener", "database"],
  "remote-login": ["remote-login", "password-login"],
  credentials: ["secrets-in-files"],
  patch: ["patch"],
  backup: ["backup"],
  canary: ["backup"],
  coverage: ["accounts", "ssh-keys", "scheduled", "autostart"],
};
const ITEM_IMPACT: Partial<Record<ItemId, 1 | 2 | 3>> = { exposure: 3, "remote-login": 3, credentials: 3, patch: 3, backup: 3, canary: 2, coverage: 2, ratelimit: 1, retention: 1 };

/**
 * The score of a row: impact times likelihood (1 to 9), three more when the report's techniques use
 * it, one more when it lies on a path rated high. The rule is Athena's own and is written here in
 * full, so that the order of the list can be checked by hand.
 */
export function scoreOf(factors: Factors): number {
  return factors.impact * factors.likelihood + (factors.usedByThreat ? 3 : 0) + (factors.onHighPath ? 1 : 0);
}

/**
 * The verdict, also Athena's own rule. Against a report only the weak points its techniques use are
 * counted: "significantly exposed" when one of them scores 12 or more and at least three score 9 or
 * more; "exposed" when one scores 9 or more; otherwise nothing was found.
 *
 * Without a report (or with one in which no technique was read) there is nothing to be "used by",
 * so every weak point is counted and the same bar is applied without the three points a report
 * adds: 9 and 6 in place of 12 and 9. `portsRead` says that the readings a verdict rests on were
 * taken (the ports and the basics check): when they were not, and nothing counted reaches the bar,
 * there is no verdict, because an empty list from an unread machine says nothing.
 */
export function verdictOf(risks: Risk[], portsRead: boolean, againstReport = true): Verdict {
  const counted = againstReport ? risks.filter((risk) => risk.factors.usedByThreat) : risks;
  // The three points a report adds are set aside, so one bar serves both cases.
  const base = counted.map((risk) => risk.score - (risk.factors.usedByThreat ? 3 : 0));
  if (!portsRead && !counted.length) return "could-not-be-read";
  if (base.some((value) => value >= 9) && base.filter((value) => value >= 6).length >= 3) return "significantly-exposed";
  if (base.some((value) => value >= 6)) return "exposed";
  return portsRead ? "nothing-found" : "could-not-be-read";
}

export function prioritise(input: { intel: ThreatIntel; recon: Recon; detections: Detections; basics: BasicsReport | null; portsRead: boolean }): Posture {
  const { intel, recon, detections, basics } = input;
  const used = new Set(intel.techniques.map((item) => item.surface));
  const techniquesOn = (surfaces: Surface[]) => intel.techniques.filter((item) => surfaces.includes(item.surface)).map((item) => item.id);
  const highPath = recon.paths.some((entry) => entry.impact === "high");
  const risks: Omit<Risk, "rank">[] = [];
  const unread: string[] = [];

  for (const item of basics?.items ?? []) {
    const surfaces = ITEM_SURFACES[item.id] ?? [];
    if (item.grade === "unknown") {
      if (surfaces.length) unread.push(`${item.title}：${item.summary}`);
      continue;
    }
    if (item.grade === "ok") continue;
    const usedByThreat = surfaces.some((surface) => used.has(surface));
    const reachable = item.id === "exposure" || item.id === "remote-login" ? recon.beyond > 0 : false;
    const factors: Factors = { impact: ITEM_IMPACT[item.id] ?? 2, likelihood: item.grade === "action" ? 3 : 2, usedByThreat, reachable, onHighPath: highPath && (item.id === "exposure" || item.id === "credentials") };
    const techniques = techniquesOn(surfaces);
    risks.push({
      title: item.title,
      score: scoreOf(factors),
      factors,
      affected: item.summary,
      why: [
        usedByThreat ? `报告里的技术用得到它（${techniques.slice(0, 5).join(" ")}${techniques.length > 5 ? " 等" : ""}）` : "报告里的技术用不到它，按平时的顺序排",
        item.grade === "action" ? "体检评为「要处理」" : "体检评为「留意」",
        reachable ? "从这台电脑之外够得到" : "",
        factors.onHighPath ? "在一条影响为高的路径上" : "",
      ]
        .filter(Boolean)
        .join("；"),
      fix: item.next ?? "见体检里这一项的说明。",
      techniques,
    });
  }

  // What the recon station found that the check has no item for.
  for (const candidate of recon.candidates.filter((entry) => entry.surface === "web-root" || entry.surface === "private-keys" || entry.surface === "shadow" || entry.surface === "password-login")) {
    const usedByThreat = used.has(candidate.surface);
    const factors: Factors = { impact: candidate.severity, likelihood: candidate.severity === 3 ? 3 : 2, usedByThreat, reachable: candidate.surface === "web-root" || candidate.surface === "password-login", onHighPath: false };
    risks.push({
      title: `${SURFACE_LABEL[candidate.surface]}：${candidate.what}`,
      score: scoreOf(factors),
      factors,
      affected: candidate.what,
      why: `${candidate.why}${usedByThreat ? "；报告里的技术用得到它" : ""}`,
      fix: intel.recommendations.find((entry) => entry.surface === candidate.surface)?.text ?? "先确认是不是你自己做的。",
      techniques: techniquesOn([candidate.surface]),
    });
  }

  // A technique the report uses that nothing here can see is a risk of its own kind: not a hole, a blind spot.
  const blind = detections.coverage.filter((row) => row.state === "gap");
  if (blind.length) {
    const factors: Factors = { impact: 2, likelihood: 2, usedByThreat: true, reachable: false, onHighPath: false };
    risks.push({
      title: "看不见的技术",
      score: scoreOf(factors),
      factors,
      affected: `报告里有 ${blind.length} 项技术，这台电脑上没有能看见它的东西：${blind.slice(0, 6).map((row) => row.technique).join(" ")}${blind.length > 6 ? " 等" : ""}`,
      why: "不是开着的门，是盲区：出了事不会有任何提示",
      fix: "看检测那一份里「缺日志」的几条，决定要不要给这台电脑加上那种日志。",
      techniques: blind.map((row) => row.technique),
    });
  }

  for (const entry of recon.surfaces.filter((surface) => surface.state === "unread")) unread.push(`${SURFACE_LABEL[entry.surface]}：${entry.evidence}`);
  // The items of the check are most of what is ranked here. Without them the list is not short, it is unread.
  if (!basics) unread.push("体检这次没有读到：下面的顺序里没有它的各项，不能当成这些项都没问题。");
  const idle = detections.coverage.filter((row) => row.state === "idle").length;
  if (idle) unread.push(`报告里有 ${idle} 项技术，Athena 有看它的办法，但值守或门口现在没在运行：等于没人在看。`);

  const ranked: Risk[] = risks.sort((a, b) => b.score - a.score || Number(b.factors.usedByThreat) - Number(a.factors.usedByThreat)).map((risk, index) => ({ ...risk, rank: index + 1 }));
  const againstReport = intel.techniques.length > 0;
  // "Nothing found" needs both readings: the ports and the check. With either missing, an empty list says nothing.
  const verdict = verdictOf(ranked, input.portsRead && basics != null, againstReport);
  const relevantCount = ranked.filter((risk) => risk.factors.usedByThreat).length;
  const relevance = intel.techniques.length
    ? `这份报告的 ${intel.techniques.length} 项技术里，${intel.techniques.filter((item) => item.surface !== "none" && item.surface !== "cloud" && item.surface !== "directory" && item.surface !== "outbound").length} 项在一台个人电脑上有对应的东西；排出来的 ${ranked.length} 项风险里，${relevantCount} 项是报告里的技术用得到的。`
    : "这份报告里没有读出技术，下面是这台电脑平时的顺序。";
  const summary = `结论：${VERDICT_LABEL[verdict]}。排了 ${ranked.length} 项风险${ranked.length ? `，最前面是「${ranked[0].title}」` : ""}。${unread.length ? `另有 ${unread.length} 项读不到，不能当成没有风险。` : ""}这是按配置${againstReport ? "和一份报告" : ""}排出来的顺序，不是保证。`;
  return { verdict, risks: ranked, unread: [...new Set(unread)], relevance, summary };
}

export function reportPosture(posture: Posture): string {
  const lines: string[] = ["# 排序：先修什么", "", posture.summary, "", "## 和这份报告的关系", "", posture.relevance, "", "## 按顺序", ""];
  if (!posture.risks.length) lines.push("没有排出需要处理的风险。", "");
  else {
    lines.push("| # | 风险 | 分数 | 影响 × 可能 | 涉及的东西 | 为什么排在这里 | 怎么做 |", "| --- | --- | --- | --- | --- | --- | --- |");
    for (const risk of posture.risks) {
      lines.push(`| ${risk.rank} | ${risk.title} | ${risk.score} | ${risk.factors.impact} × ${risk.factors.likelihood}${risk.factors.usedByThreat ? " + 3" : ""}${risk.factors.onHighPath ? " + 1" : ""} | ${risk.affected.replace(/\|/g, "／")} | ${risk.why} | ${risk.fix.replace(/\|/g, "／")} |`);
    }
    lines.push("");
  }
  if (posture.unread.length) lines.push("## 读不到的（不能当成低风险）", "", ...posture.unread.map((entry) => `- ${entry}`), "");
  lines.push("## 分数怎么来的", "", "- 影响（1 到 3）乘以可能（1 到 3）；报告里的技术用得到它，加 3；在一条影响为高的路径上，加 1。", "- 结论的规则：只数报告里的技术用得到的风险。有一项在 12 分以上、而且有三项在 9 分以上，是「显著暴露」；有一项在 9 分以上，是「暴露」。", "- 没有报告（或者报告里没有读出技术）的时候，所有风险都数，没有那 3 分，线也各低 3 分：9 分和 6 分。", "- 这些规则是 Athena 自己定的，写在代码里，可以照着核对。");
  return lines.join("\n");
}
