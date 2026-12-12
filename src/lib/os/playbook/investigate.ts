import type { PrismaClient } from "@prisma/client";
import { techniqueById } from "./attack";
import { BUILT_IN } from "./detect";

/**
 * A fifth station, for a playbook of its own: put one finding of the watch back into its context.
 *
 * Athena's watch says a thing once and cuts on the ledger. This station answers what a person asks
 * next: what else happened around then, has this kind of thing happened before, which techniques
 * would leave such a sign, what should I look at first, and what did Athena do at the time.
 *
 * It reads Athena's own audit ledger and nothing else: not this computer, not a log, not the network.
 * A row of the ledger holds a time, a kind, a count and a short hash, written by Athena itself. No
 * name of a task, account or address is in it, and nothing a caller sent. So the station can place a
 * finding among the others; it cannot tell whether the finding was an attack, and it never says so.
 */

export type FindingKind = "logon" | "user" | "task" | "start" | "canary" | "door-decoy" | "door-framework-agent" | "door-burst" | "door-honeytoken" | "door";
export type FindingRow = { id: string; at: number; kind: FindingKind; module: string; cut: boolean; failed: number | null };
export type Assessment = "none" | "single" | "repeated" | "combined";
export type Investigation = {
  focus: FindingRow | null;
  /** Findings from a day before the focus to a day after it, the focus included, oldest first. */
  around: FindingRow[];
  /** How often each kind was found in the last fourteen days, the most frequent first. */
  fortnight: { kind: FindingKind; count: number }[];
  total: number;
  assessment: Assessment;
  techniques: { id: string; name: string }[];
  checks: string[];
  summary: string;
};

const DAY = 86_400_000;

export const KIND_LABEL: Record<FindingKind, string> = {
  logon: "登录失败堆高",
  user: "本机账户凭据或 SSH 授权公钥被改",
  task: "新的计划任务",
  start: "新的开机启动项",
  canary: "诱饵文件被改写、删除或改名",
  "door-decoy": "门口：有人请求了诱饵地址",
  "door-framework-agent": "门口：攻击框架默认的用户代理",
  "door-burst": "门口：一分钟里成批试路径",
  "door-honeytoken": "门口：假凭据被拿回来用了",
  door: "门口的迹象",
};

/** Which of the things Athena already watches (detect.ts) a kind of finding is. */
const WATCHED: Record<FindingKind, string | null> = {
  logon: "watch-failed-logons",
  user: "watch-new-credentials",
  task: "watch-new-task",
  start: "watch-new-start",
  canary: "canary-files",
  "door-decoy": "door-decoy",
  "door-framework-agent": "door-agent",
  "door-burst": "door-burst",
  "door-honeytoken": "door-honeytoken",
  door: null,
};

const AT_THE_DOOR = "Athena 只听本机，所以敲门的只能是这台电脑上的程序，或者你浏览器里开着的网页：看看有没有不认识的程序在跑，有没有来路不明的网页或扩展开着。";

/** What to look at first, per kind. Fixed sentences: nothing here comes from a finding. */
const CHECKS: Record<FindingKind, string[]> = {
  logon: ["先想想是不是你自己：记错了口令，或者别的设备上还存着旧口令。", "不是你的话，看体检里「远程登录怎么锁」这一项：远程登录能不能只用密钥，或者只对用得着的地址开放。", "看失败之后有没有一次成功的登录；有的话，改掉那个账户的口令。"],
  user: ["打开系统的账户列表，看有没有不认识的账户。", "看 ~/.ssh/authorized_keys 里有没有不认识的公钥。", "如果是你自己刚改了口令或加了账户，这件事可以放下。"],
  task: ["打开计划任务（Windows 的任务计划程序；Linux 的 crontab -l 和 /etc/cron.d），看新任务是谁建的、执行的是什么。", "不认识的先停用，不要急着删：留着它，以后才核对得了。"],
  start: ["看新出现的开机启动项指向哪个程序、是什么时候装的。", "不认识的先停用，不要急着删。"],
  canary: ["先别关机。", "看放重要文件的文件夹里有没有文件被改了后缀或打不开。", "确认备份盘现在没有插着。", "如果是你自己整理文件时动的，运行 npm run basics -- canary reset。"],
  "door-decoy": [AT_THE_DOOR],
  "door-framework-agent": [AT_THE_DOOR, "带着攻击框架默认的用户代理，说明对方用的是没有改过设置的现成工具。"],
  "door-burst": [AT_THE_DOOR, "成批试路径是程序在找入口：做一次体检，看「后门和窗户」这一项里有什么是对外开着的。"],
  "door-honeytoken": [AT_THE_DOOR, "有人读了假页面，并且在试里面的东西。假凭据打不开任何东西；但同一个程序也可能在找真的：看体检里「凭据」这一项，考虑把真的密钥换掉。"],
  door: [AT_THE_DOOR],
};

/** Which finding to look at when one reading made several: the one that says the most. */
const WEIGHT: Record<FindingKind, number> = { canary: 5, "door-honeytoken": 5, user: 4, task: 3, start: 3, "door-framework-agent": 3, "door-burst": 2, logon: 2, "door-decoy": 1, door: 1 };

/**
 * One row of the audit ledger as the watch wrote it: "<kind> <note> sig=<hash>". Null for a row that
 * is not in that form. A door finding's row also says which of the four signs it was ("sign=decoy").
 */
export function parseFindingRow(row: { id: string; at: Date; moduleSlug: string; detail: string }): FindingRow | null {
  const hit = /^(logon|user|task|start|canary|door) ([^\n]{0,160})$/.exec(row.detail);
  const at = row.at.getTime();
  if (!hit || !Number.isFinite(at)) return null;
  const sign = /\bsign=(decoy|framework-agent|burst|honeytoken)\b/.exec(hit[2])?.[1];
  const kind: FindingKind = hit[1] === "door" ? (sign ? (`door-${sign}` as FindingKind) : "door") : (hit[1] as FindingKind);
  const failed = /\bfailed=(\d{1,7})\b/.exec(hit[2]);
  return { id: row.id, at, kind, module: row.moduleSlug.slice(0, 40), cut: !/\btold-only\b/.test(hit[2]), failed: failed ? Number(failed[1]) : null };
}

/** The watch's findings of the last fourteen days, oldest first. */
export async function readFindings(prisma: PrismaClient, now = Date.now()): Promise<FindingRow[]> {
  const rows = await prisma.auditEvent.findMany({ where: { action: "local_breaker", at: { gte: new Date(now - 14 * DAY) } }, select: { id: true, at: true, moduleSlug: true, detail: true }, orderBy: { at: "asc" }, take: 2000 });
  return rows.map(parseFindingRow).filter((row): row is FindingRow => row !== null);
}

/**
 * Place one finding among the others. `focusId` names a row of the audit ledger; without one, or
 * with one that is not there, the latest finding is taken. One reading of the watch can make
 * several findings within the same two minutes: of those, the one that says the most is taken.
 *
 * The assessment is Athena's own rule, in full: findings of two or more kinds within a day of the
 * focus are "combined"; otherwise the same kind three or more times in fourteen days is "repeated";
 * otherwise "single". None of the three says "attack" or "false alarm": the ledger cannot know that.
 */
export function investigate(input: { findings: FindingRow[]; focusId?: string | null; now: number }): Investigation {
  const findings = input.findings.filter((row) => row.at >= input.now - 14 * DAY && row.at <= input.now + DAY).sort((a, b) => a.at - b.at);
  const last = findings[findings.length - 1] ?? null;
  const batch = last ? findings.filter((row) => last.at - row.at <= 120_000) : [];
  const focus = findings.find((row) => row.id === input.focusId) ?? [...batch].sort((a, b) => WEIGHT[b.kind] - WEIGHT[a.kind] || b.at - a.at)[0] ?? null;
  const counts = new Map<FindingKind, number>();
  for (const row of findings) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
  const fortnight = [...counts.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
  if (!focus) {
    return { focus: null, around: [], fortnight, total: 0, assessment: "none", techniques: [], checks: [], summary: "过去十四天，值守没有报过任何事。这只说明值守没有看到；值守没在运行的时间里发生的事，它不知道。" };
  }
  const around = findings.filter((row) => Math.abs(row.at - focus.at) <= DAY);
  const kindsAround = new Set(around.map((row) => row.kind));
  const assessment: Assessment = kindsAround.size >= 2 ? "combined" : (counts.get(focus.kind) ?? 0) >= 3 ? "repeated" : "single";
  const watched = WATCHED[focus.kind];
  const techniques = (BUILT_IN.find((entry) => entry.id === watched)?.techniques ?? []).map((id) => ({ id, name: techniqueById(id)?.name ?? "" }));
  const said: Record<Exclude<Assessment, "none">, string> = {
    combined: `这件事前后一天之内，值守一共报了 ${around.length} 件、${kindsAround.size} 类不同的事。几类不同的迹象凑在一起，比单独一件更值得当真：按下面的顺序核对。`,
    repeated: `这一类事过去十四天里报了 ${counts.get(focus.kind)} 次。反复出现的，要么是你自己的某个习惯，要么是有人在反复试：核对一次，弄清是哪一种。`,
    single: "前后一天之内只有这一件，过去十四天里这一类也不到三次。单独一件，核对一下就可以放下。",
  };
  const summary = `最近的一件发现是「${KIND_LABEL[focus.kind]}」。${said[assessment]}这是不是一次真的入侵，Athena 判断不了：账本里只有时间、类别和数量。`;
  return { focus, around, fortnight, total: findings.length, assessment, techniques, checks: CHECKS[focus.kind], summary };
}

/** A time as this machine's clock shows it. */
function clock(at: number): string {
  const date = new Date(at);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** What Athena did at the time. Of the signs at the door only a decoy credential coming back pauses the outside model calls. */
const did = (row: FindingRow) => {
  if (!row.cut) return "只说了一次，没有落刀（当时杀开关按着）";
  const paused = !row.kind.startsWith("door") || row.kind === "door-honeytoken";
  return paused ? "已处理：在演示账本上落了刀，暂停了对外模型调用" : "已处理：在演示账本上落了刀";
};

export function reportInvestigation(found: Investigation): string {
  const lines: string[] = ["# 调查：这件发现前后发生了什么", "", found.summary, ""];
  if (!found.focus) {
    lines.push("## 这次读数的边界", "", "- 只读了 Athena 自己的审计账本，没有读这台电脑，没有联网。", "- 没有发现不等于安全。");
    return lines.join("\n");
  }
  const focus = found.focus;
  lines.push("## 这件发现", "", `- 是什么：${KIND_LABEL[focus.kind]}${focus.failed != null && focus.kind === "logon" ? `（当时一分钟内失败 ${focus.failed} 次）` : ""}`, `- 什么时候：${clock(focus.at)}`, `- Athena 当时做了什么：${did(focus)}`, `- 账本里的编号：${focus.id}`, "");
  lines.push("## 前后一天之内", "", "| 时间 | 发现 | Athena 当时 |", "| --- | --- | --- |");
  for (const row of found.around.slice(-40)) lines.push(`| ${clock(row.at)} | ${KIND_LABEL[row.kind]}${row.id === focus.id ? "（就是这一件）" : ""} | ${row.cut ? "处理了" : "只说了一次"} |`);
  if (found.around.length > 40) lines.push(`| … | 更早的 ${found.around.length - 40} 件没有列出 | |`);
  lines.push("", "## 过去十四天", "", `值守一共报了 ${found.total} 件：${found.fortnight.map((entry) => `${KIND_LABEL[entry.kind]} ${entry.count} 次`).join("；")}。`, "");
  lines.push("## 留下这种迹象的技术", "");
  if (found.techniques.length) lines.push(...found.techniques.map((item) => `- ${item.id} ${item.name}`), "", "这是「哪些技术会留下这种迹象」，不是「对方用了这些技术」。", "");
  else lines.push("这一类迹象没有对到技术表里的条目。", "");
  lines.push("## 先核对什么", "", ...found.checks.map((entry, index) => `${index + 1}. ${entry}`), "");
  lines.push(
    "## 怎么读这一份",
    "",
    "- 判断只有三种，规则是 Athena 自己定的：前后一天之内有两类以上不同的发现，是「几件事凑在一起」；否则同一类十四天里三次以上，是「反复出现」；否则是「单独一件」。",
    "- 三种都不等于「是入侵」或「是误报」。账本里只有时间、类别和数量，没有任务名、账户名或来源地址。",
    "- 只读了 Athena 自己的审计账本：没有读这台电脑，没有读日志，没有联网。值守没在运行的时间里发生的事不在里面。",
  );
  return lines.join("\n");
}
