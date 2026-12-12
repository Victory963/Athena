import { createHash } from "crypto";
import type { PrismaClient } from "@prisma/client";
import { runBasics, type BasicsReport, type FrontGuard } from "../basics";
import { isWsl, readExposure, type ExposureReading } from "../basics/exposure";
import { stateDir as breakerStateDir } from "../local-breaker";
import { TECHNIQUES } from "./attack";
import { authorDetections, readHistory, reportDetections, type Detections, type History, type Telemetry } from "./detect";
import { investigate, KIND_LABEL, readFindings, reportInvestigation, type FindingRow, type Investigation } from "./investigate";
import { prioritise, reportPosture, VERDICT_LABEL, type Posture, type Verdict } from "./posture";
import { assessExposure, readHostFacts, reportRecon, type HostFacts, type Recon } from "./recon";
import { extractThreatIntel, inert, reportThreatIntel, REPORT_MAX_CHARS, wellFormed, type ThreatIntel } from "./threat-intel";

/**
 * Playbooks: one threat report in, four answers out.
 *
 *   what did the attacker do          (threat intelligence, from the report alone)
 *   am I exposed                      (recon, from this machine's configuration)
 *   can I detect it                   (detection authoring, drafts replayed over this machine's logs)
 *   what do I fix first               (posture prioritisation)
 *
 * Every station only reads. Nothing here presses, cuts, blocks or installs: the fifteen signed
 * actions are not touched, and the drafts of detections go to the owner as one pending proposal.
 * A run is recorded as a session with one step per station; a session is written once.
 *
 * A fifth station stands apart from the four: it takes no report and reads only Athena's own audit
 * ledger, to put one finding of the watch back into its context (investigate.ts).
 */

export type Station = "threat-intelligence" | "recon" | "detection-authoring" | "posture-prioritization" | "investigation";
export type PlaybookName = "protect-against-a-threat" | "extract-threat-intelligence" | "detect-emerging-threats" | "identify-attack-paths" | "plan-posture-remediation" | "investigate-findings";
export type SessionStatus = "in_progress" | "completed" | "ended_with_failures";

export const STATION_LABEL: Record<Station, string> = {
  "threat-intelligence": "威胁情报：对方做了什么",
  recon: "侦察：我暴露吗",
  "detection-authoring": "检测：我看得见吗",
  "posture-prioritization": "排序：先修什么",
  investigation: "调查：这件发现前后发生了什么",
};

export const PLAYBOOKS: { name: PlaybookName; title: string; does: string; stations: Station[]; needsReport: boolean }[] = [
  { name: "protect-against-a-threat", title: "针对一份威胁报告做防护", does: "读一份威胁报告，回答三个问题：我暴露吗、我看得见吗、先修什么。", stations: ["threat-intelligence", "recon", "detection-authoring", "posture-prioritization"], needsReport: true },
  { name: "extract-threat-intelligence", title: "只读威胁报告", does: "把一份威胁报告读成行为人、工具、指标和 ATT&CK 技术。不读这台电脑。", stations: ["threat-intelligence"], needsReport: true },
  { name: "detect-emerging-threats", title: "按一份威胁报告起草检测", does: "读一份威胁报告，对照 Athena 已经在看的，给没覆盖的起草检测并在本机日志上回放。", stations: ["threat-intelligence", "detection-authoring"], needsReport: true },
  { name: "identify-attack-paths", title: "盘点攻击路径", does: "不用报告。假设对外的监听被接管，看它够得到什么。只凭配置，不连接任何东西。", stations: ["recon"], needsReport: false },
  { name: "plan-posture-remediation", title: "排修复顺序", does: "不用报告。把这台电脑现在的薄弱处按影响和可能排个先后。", stations: ["recon", "posture-prioritization"], needsReport: false },
  { name: "investigate-findings", title: "调查值守的发现", does: "不用报告。把值守最近报的一件事放回前后文里看：前后还发生了什么、哪些技术会留下这种迹象、先核对什么。只读 Athena 自己的账本。", stations: ["investigation"], needsReport: false },
];

export type Glance = Partial<Record<Station, string[]>>;
export type StepResult = { station: Station; status: "completed" | "failed"; report: string; output: unknown; ms: number };
export type SessionResult = { id: string | null; playbook: PlaybookName; title: string; status: SessionStatus; verdict: Verdict | null; glance: Glance; steps: StepResult[]; proposalMade: boolean };

export type Sources = {
  exposure?: () => Promise<ExposureReading>;
  host?: () => Promise<HostFacts>;
  basics?: () => Promise<BasicsReport | null>;
  history?: () => Promise<{ history: History; available: Record<Telemetry, boolean> }>;
  findings?: () => Promise<FindingRow[]>;
  wsl?: boolean;
  /** The clock, for the station that looks back over the ledger. */
  now?: number;
};

/** A report that names nothing: for the playbooks that look at this machine without one. Every technique in the table stands in, so every surface is looked at. */
function everyTechnique(): ThreatIntel {
  return {
    title: "（没有报告：看这台电脑上每一类东西）",
    chars: 0,
    truncated: false,
    actors: [],
    tools: [],
    indicators: [],
    techniques: TECHNIQUES.filter((item) => item.surface !== "none").map((item) => ({ id: item.id, name: item.name, tactics: item.tactics, surface: item.surface, how: "described" as const, evidence: "" })),
    unknownIds: [],
    behaviours: [],
    recommendations: [],
    summary: "",
  };
}

function glanceOf(station: Station, output: unknown): string[] {
  if (station === "threat-intelligence") {
    const intel = output as ThreatIntel;
    const count = (kinds: string[]) => intel.indicators.filter((item) => kinds.includes(item.kind)).length;
    return [`${intel.techniques.length} 项 ATT&CK 技术`, `${intel.actors.length} 个行为人，${intel.tools.length} 个工具`, `地址 ${count(["ipv4", "ipv6"])} 个，用户代理 ${count(["user-agent"])} 个`, intel.behaviours.length ? `行为特征 ${intel.behaviours.length} 条` : "没有读出行为特征"];
  }
  if (station === "recon") {
    const recon = output as Recon;
    return [
      `${recon.beyond} 个监听不限于本机（共 ${recon.listeners} 个）`,
      `先看的候选 ${recon.candidates.length} 个`,
      `路径：高 ${recon.paths.filter((p) => p.impact === "high").length}，中 ${recon.paths.filter((p) => p.impact === "medium").length}，低 ${recon.paths.filter((p) => p.impact === "low").length}`,
      "只凭配置，没有连接或利用任何东西",
    ];
  }
  if (station === "detection-authoring") {
    const found = output as Detections;
    const covered = found.coverage.filter((row) => row.state === "covered" || row.state === "proposed").length;
    return [
      `起草 ${found.proposals.length} 条检测`,
      `${found.coverage.length} 项技术里 ${covered} 项有着落`,
      `估计可启用 ${found.proposals.filter((p) => p.rating === "ready").length}，要先调 ${found.proposals.filter((p) => p.rating === "tuning").length}，缺日志 ${found.proposals.filter((p) => p.rating === "gap").length}`,
      found.turnedDown.length ? "一条什么都报的规则没有起草" : "没有一条被自动启用",
    ];
  }
  if (station === "investigation") {
    const found = output as Investigation;
    if (!found.focus) return ["过去十四天值守没有报过事", "只读了 Athena 自己的账本"];
    const kinds = new Set(found.around.map((row) => row.kind)).size;
    return [`最近一件：${KIND_LABEL[found.focus.kind]}`, `前后一天之内 ${found.around.length} 件，${kinds} 类`, `过去十四天 ${found.total} 件`, found.assessment === "combined" ? "几件不同的事凑在一起" : found.assessment === "repeated" ? "这一类反复出现" : "单独一件", "是不是入侵，账本判断不了"];
  }
  const posture = output as Posture;
  return [`${posture.risks.length} 项排了序的风险`, ...posture.risks.slice(0, 4).map((risk) => `#${risk.rank} ${risk.title}`), ...(posture.unread.length ? [`${posture.unread.length} 项读不到`] : [])].slice(0, 6);
}

/** The start of the report, made harmless, for the session list. */
function excerptOf(text: string): string {
  return inert(text.slice(0, 2000), 300);
}

/** A station's output as it is stored: whole, or (should it ever be that large) a note that it was too large. Never half a document. */
function storedOutput(output: unknown): string {
  const json = JSON.stringify(output ?? {});
  return json.length <= 400_000 ? json : JSON.stringify({ tooLarge: true, chars: json.length });
}

/**
 * Run a playbook. With `persist` false nothing is written (the self-check and a dry run use that).
 * A station that fails is recorded as failed and the ones after it carry on with what there is.
 */
export async function runPlaybook(input: {
  prisma: PrismaClient;
  name: PlaybookName;
  text?: string;
  title?: string;
  sources?: Sources;
  persist?: boolean;
  stateDir?: string;
  athenaPort?: number | null;
  /** What stands in front of Athena's interface, when the caller is not the server itself (the terminal asks the running server). Left out inside the server, which knows. */
  front?: FrontGuard;
}): Promise<SessionResult> {
  const playbook = PLAYBOOKS.find((item) => item.name === input.name);
  if (!playbook) throw new Error(`no playbook named ${input.name}`);
  const text = (input.text ?? "").slice(0, REPORT_MAX_CHARS + 1);
  if (playbook.needsReport && text.trim().length < 80) throw new Error("这个剧本要一份威胁报告的正文（至少几句话）。");
  const persist = input.persist !== false;
  const prisma = input.prisma;
  const state = input.stateDir ?? breakerStateDir();
  const sources = input.sources ?? {};

  let intel: ThreatIntel | null = playbook.needsReport ? null : everyTechnique();
  let recon: Recon | null = null;
  let detections: Detections | null = null;
  let posture: Posture | null = null;
  let basics: BasicsReport | null | undefined;
  let exposure: ExposureReading | null = null;
  // The name of a run is shown in the chat, the terminal and the governance list. When it comes from the
  // report (or was typed), it is cleaned like every other value from the report.
  const firstTitle = inert((input.title ?? "").trim(), 160) || (playbook.needsReport ? extractThreatIntel(text.slice(0, 4000)).title : playbook.title);

  const session = persist
    ? await prisma.playbookSession.create({ data: { playbook: playbook.name, title: firstTitle.slice(0, 160), inputSha: createHash("sha256").update(text).digest("hex"), inputChars: text.length, excerpt: excerptOf(text), status: "in_progress" } })
    : null;

  const readBasics = async () => {
    if (basics !== undefined) return basics;
    // The check is read once and shared. It is asked to look only: no row in the ledger, no canary
    // file planted, no clock started for a waiting update. A playbook leaves this computer as it found it.
    basics = sources.basics ? await sources.basics() : await runBasics({ prisma, persist: false, observe: true, stateDir: state, athenaPort: input.athenaPort ?? null, ...(input.front === undefined ? {} : { front: input.front }) }).catch(() => null);
    return basics;
  };

  const steps: StepResult[] = [];
  const glance: Glance = {};
  for (const [ordinal, station] of playbook.stations.entries()) {
    const started = Date.now();
    const row = session ? await prisma.playbookStep.create({ data: { sessionId: session.id, ordinal, station, status: "in_progress", startedAt: new Date(started) } }) : null;
    let report = "";
    let output: unknown = null;
    let status: StepResult["status"] = "completed";
    try {
      if (station === "threat-intelligence") {
        intel = extractThreatIntel(text, input.title);
        output = intel;
        report = reportThreatIntel(intel);
        // A name that looks like a group's is not enough: without a technique or an indicator there is nothing for the later stations to work from.
        if (!intel.techniques.length && !intel.indicators.length) throw new Error("这段文字里没有读出技术或指标：它可能不是一份威胁报告。");
      } else if (station === "recon") {
        const [reading, host, check] = await Promise.all([sources.exposure ? sources.exposure() : readExposure(input.athenaPort ?? null), sources.host ? sources.host() : readHostFacts(), readBasics()]);
        exposure = reading;
        recon = assessExposure({ intel: intel ?? everyTechnique(), exposure: reading, host, basics: check, wsl: sources.wsl ?? isWsl() });
        output = recon;
        report = reportRecon(recon);
      } else if (station === "detection-authoring") {
        const { history, available } = sources.history ? await sources.history() : await readHistory({ prisma, stateDir: state });
        detections = authorDetections({ intel: intel ?? everyTechnique(), history, available });
        output = detections;
        report = reportDetections(detections);
      } else if (station === "investigation") {
        // The text, when it is given, names the row of the audit ledger to look at; otherwise the latest finding is taken.
        const now = sources.now ?? Date.now();
        const focusId = /^[a-z0-9]{10,40}$/i.test(text.trim()) ? text.trim() : null;
        const found = investigate({ findings: sources.findings ? await sources.findings() : await readFindings(prisma, now), focusId, now });
        output = found;
        report = reportInvestigation(found);
      } else {
        const empty: Recon = recon ?? { listeners: 0, beyond: 0, surfaces: [], candidates: [], paths: [], confirmed: false, limits: [], summary: "" };
        const none: Detections = detections ?? { coverage: [], proposals: [], turnedDown: [], builtIn: [], baseline14: 0, threshold: 3, door: null, summary: "" };
        posture = prioritise({ intel: playbook.needsReport && intel ? intel : { ...everyTechnique(), techniques: [] }, recon: empty, detections: none, basics: (await readBasics()) ?? null, portsRead: exposure?.ok === true });
        output = posture;
        report = reportPosture(posture);
      }
      glance[station] = glanceOf(station, output);
    } catch (error) {
      status = "failed";
      report = `${report ? `${report}\n\n` : ""}这一站没有做完：${error instanceof Error ? error.message : String(error)}`;
      glance[station] = ["这一站没有做完"];
    }
    const ms = Date.now() - started;
    steps.push({ station, status, report, output, ms });
    if (row) await prisma.playbookStep.update({ where: { id: row.id }, data: { status, finishedAt: new Date(), output: storedOutput(output), report: wellFormed(report.slice(0, 200_000)) } });
    // Without a reading of the report there is nothing for the later stations to work from.
    if (station === "threat-intelligence" && status === "failed") break;
  }

  const failed = steps.some((step) => step.status === "failed") || steps.length < playbook.stations.length;
  const status: SessionStatus = failed ? "ended_with_failures" : "completed";
  const verdict: Verdict | null = (posture as Posture | null)?.verdict ?? null;
  let proposalMade = false;
  const drafted: Detections | null = detections;
  if (session) {
    await prisma.playbookSession.update({ where: { id: session.id }, data: { status, verdict, glance: JSON.stringify(glance), finishedAt: new Date() } });
    await prisma.auditEvent
      .create({ data: { actor: "human", moduleSlug: "playbook", action: "playbook_run", detail: `${playbook.name} status=${status}${verdict ? ` verdict=${verdict}` : ""} session=${session.id}`.slice(0, 240) } })
      .catch(() => undefined);
    // The drafts go to the owner as one pending proposal. A second run on the same report does not add another.
    if (drafted && drafted.proposals.length) {
      const title = `防护剧本起草了 ${drafted.proposals.length} 条检测，等你看：${firstTitle}`.slice(0, 180);
      const waiting = await prisma.governanceProposal.findFirst({ where: { kind: "detection-drafts", title, status: "pending" } }).catch(() => null);
      if (!waiting) {
        await prisma.governanceProposal
          .create({
            data: {
              kind: "detection-drafts",
              title,
              detail: `会话 ${session.id}。${drafted.proposals.map((entry) => `${entry.title}（${entry.rating}）`).join("；")}。这些是草稿，没有一条被启用；批准只表示你看过了。`.slice(0, 1800),
            },
          })
          .then(() => (proposalMade = true))
          .catch(() => undefined);
      }
    }
  }
  return { id: session?.id ?? null, playbook: playbook.name, title: firstTitle, status, verdict, glance, steps, proposalMade };
}

export const STATUS_LABEL: Record<string, string> = { in_progress: "进行中", completed: "已完成", ended_with_failures: "做完了，但有一站失败" };

/** When a session started, by this machine's own clock: Athena runs on the owner's computer, so that is the owner's time. */
export function sessionClock(at: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** The four columns, one per station, as text for the chat and the terminal. */
export function speakGlance(result: Pick<SessionResult, "title" | "status" | "verdict" | "glance" | "playbook">): string {
  const playbook = PLAYBOOKS.find((item) => item.name === result.playbook);
  const lines = [`${playbook?.title ?? result.playbook}：${result.title}`, `状态：${STATUS_LABEL[result.status] ?? result.status}${result.verdict ? `；结论：${VERDICT_LABEL[result.verdict]}` : ""}`];
  for (const station of playbook?.stations ?? []) lines.push(`【${STATION_LABEL[station]}】${(result.glance[station] ?? ["没有结果"]).join("；")}`);
  lines.push("这些是只读的分析，没有改动这台电脑，也没有启用任何检测。");
  return lines.join("\n");
}

export async function listSessions(prisma: PrismaClient, take = 20) {
  return prisma.playbookSession.findMany({ orderBy: { startedAt: "desc" }, take, select: { id: true, startedAt: true, finishedAt: true, playbook: true, title: true, status: true, verdict: true, glance: true, inputChars: true } });
}

export async function loadSession(prisma: PrismaClient, id: string) {
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return null;
  return prisma.playbookSession.findUnique({ where: { id }, include: { steps: { orderBy: { ordinal: "asc" } } } });
}
