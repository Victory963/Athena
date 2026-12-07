import { getHeapStatistics } from "v8";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSeeded } from "@/lib/seed";
import { executeLoop, setKill, tickSim } from "@/lib/os/engine";
import { moduleBySlug } from "@/lib/os/catalog";
import { isSignalShape } from "@/lib/os/signals";
import { senseHost } from "@/lib/os/host-sense";
import {
  asksToSeeHost,
  describeWatch,
  parseIntent,
  speakDeclined,
  speakGroundedStatus,
  speakHfIncident,
  speakHost,
  speakIdeas,
  speakNoSeat,
  speakNothingPending,
  speakOpening,
  speakPentagi,
  speakPrinciples,
  speakRefuse,
  speakAdversary,
  speakRefuseTools,
  speakRun,
  speakSeatWaking,
  speakUnsupported,
  speakStatus,
  speakSuggestion,
  speakTalk,
  type DotIntent,
  type DotSpeech,
  type WatchReading,
} from "@/lib/os/dot-mind";
import { activeGuardLabel, guardStatus, rankGuards } from "@/lib/os/guard-rank";
import { readPin } from "@/lib/os/guard-roster";
import { glmStatus } from "@/lib/os/glm-resident";
import { askDefender, askLocalSeatDetailed, isOffenseTool, isUncensored, speakStack, stackBoard } from "@/lib/os/model-stack";
import { auditOwnerRepo, auditSpeech } from "@/lib/os/owner-audit";
import { runBasics, speakBasics } from "@/lib/os/basics";
import { canaryDecision, canaryFolders, checkCanaries, plantCanaries, showFolder, tripFolders, tripKey, type CanaryReading, type Trip } from "@/lib/os/basics/canary";
import { noteBeat } from "@/lib/os/basics/coverage";
import { dropNotices, findingSig, noticeTime, overflowId, peekNotices, queueNotice, speakNotice, speakOverflow, takeNotices, type Finding, type Notice } from "@/lib/os/basics/notices";
import { AUDIT_SCOPE_NOTE, applyRun, auditJob, beginAudit, closeStale, importAgentRun, latestImported, latestRun, speakAuditStarted, speakAuditStatus } from "@/lib/os/security-audit";
import { groundReply, vetReply } from "@/lib/os/prompt-rules";
import { FAMILY_MOVE, TRIAGE_SYSTEM, matchSymptom, readSuggestion, worthAsking, type Move } from "@/lib/os/triage";
import {
  blockPublicSource,
  claimBreaker,
  decideBreakers,
  expireBreakerRules,
  holdOutbound,
  isQuiet,
  noteBaseline,
  outboundHeld,
  readLocalBreaker,
  rememberBreaker,
  stateDir,
  unclaimBreaker,
  type BreakerDecision,
} from "@/lib/os/local-breaker";
import { listSessions, runPlaybook, sessionClock, speakGlance, type Glance, type PlaybookName, type SessionStatus } from "@/lib/os/playbook";
import { memoryNote } from "@/lib/os/memory-note";
import { decideDoor, doorHoldsOutbound, doorSignOf, readDoorSigns } from "@/lib/os/playbook/door";
import type { Verdict } from "@/lib/os/playbook/posture";
import { readOpponentMove, reviewCall } from "@/lib/os/upgrade";
import { ACTUATOR_LABEL, fitnessOf, planMtd, type PolicyClass } from "@/lib/os/constitution";

export const dynamic = "force-dynamic";

/**
 * A reading waiting for the owner's "确认". It is the only way a rule match on
 * a routine-sounding line, or any reading proposed by a model, can become a
 * cut. It lapses after three minutes or as soon as the owner says anything else.
 */
/**
 * `typed` marks a question put to the owner about a report they typed (a rule that only ever asks).
 * Such a question is answered by the word it asks for, 「确认」. A passing 「好的」 or "ok" is what
 * people say to anything, and it must not start a cut.
 */
let pendingMove: { move: Move; at: number; typed?: boolean } | null = null;
const PENDING_TTL_MS = 3 * 60 * 1000;
const SAYS_CONFIRM = /^(确认|确定|確認(します)?|確定|按这个(处理|来)|就这么办|落刀|confirm)[!！。.\s]*$/i;
/**
 * The playbooks from the chat. A threat report is never taken here (the page and the terminal take
 * it); the chat says how, shows the last run, or runs the one playbook that needs no report.
 */
async function playbookAnswer(ask: "paths" | "last" | "how" | "investigate"): Promise<DotSpeech> {
  const how = "防护剧本：给一份威胁报告，得到四个回答（对方做了什么、我暴露吗、我看得见吗、先修什么）。报告的正文在控制台的「防护剧本」页贴进去，或者在终端运行 npm run playbook -- protect 报告.txt。对话里不收报告：报告里会点名攻击工具，那样的话在这里一律被拒绝。";
  if (ask === "paths") {
    // Asked for by name: the owner's consent to read this machine's own configuration.
    const port = Number(process.env.ATHENA_LISTEN_PORT);
    const result = await runPlaybook({ prisma, name: "identify-attack-paths", athenaPort: Number.isInteger(port) && port > 0 ? port : null });
    return { mood: "watching", intent: "playbook", text: `${speakGlance(result)}\n完整的报告在控制台的「防护剧本」页${result.id ? `（会话 ${result.id}）` : ""}。` };
  }
  if (ask === "investigate") {
    // Reads Athena's own audit ledger only: no reading of this machine is taken.
    const result = await runPlaybook({ prisma, name: "investigate-findings" });
    return { mood: "watching", intent: "playbook", text: `${speakGlance(result)}\n完整的报告（前后一天的时间线、先核对什么）在控制台的「防护剧本」页${result.id ? `（会话 ${result.id}）` : ""}。` };
  }
  const last = (await listSessions(prisma, 1))[0];
  if (!last) return { mood: "idle", intent: "playbook", text: `${how}\n还没有做过会话。` };
  const told = speakGlance({ title: last.title, status: last.status as SessionStatus, verdict: last.verdict as Verdict | null, glance: JSON.parse(last.glance) as Glance, playbook: last.playbook as PlaybookName });
  return { mood: "idle", intent: "playbook", text: ask === "last" ? `最近一次（${sessionClock(last.startedAt)}）：\n${told}` : `${how}\n\n最近一次：\n${told}` };
}

/** A typed line is a few sentences. Anything longer is cut before it is read: every rule below reads the whole line. */
const MESSAGE_MAX = 8000;

/** The last breaker reading, kept so a status answer and a seat's prompt carry real numbers. */
let lastWatch: WatchReading | null = null;

/**
 * What the server's own watch found. The server polls itself once a minute
 * (scripts/serve.cjs); if that poll cuts, there is nobody to show the sentence
 * to, so the finding waits for a poll that comes from a page. It waits as a
 * fact in a file in the state folder (basics/notices.ts), so a restart does not
 * lose it, and it stays there until the page says it has shown it.
 *
 * `fullSentences` keeps the complete wording for as long as this process lives:
 * the fact file leaves out most of it on purpose. `unseenNotices` is only the
 * fallback for when that file cannot be written.
 */
let unseenNotices: string[] = [];
/** When the owner was last told that memory is running out. Said once an hour at most. */
let memorySaidAt = 0;
const fullSentences = new Map<string, string>();

/** How many findings one reading acts on. Each is a cut on the ledger; what is left over is still there for the next reading. */
const FINDINGS_PER_READING = 6;

/**
 * Look at the canary files; plant them on the first reading. A failure here never stops the watch.
 * `folders` is the list from the settings: only canaries in those folders are looked at or named.
 */
async function watchCanaries(folders: string[]): Promise<CanaryReading | null> {
  const file = path.join(stateDir(), "canary.json");
  try {
    let reading = await checkCanaries(file, folders);
    // Plant only when nothing was ever planted. A record that is damaged or gone is a trip, and planting would bury it.
    if (reading.armed === 0 && reading.stale === 0 && (reading.record === "ok" || reading.record === "absent")) {
      await plantCanaries(file, folders);
      reading = await checkCanaries(file, folders);
    }
    return reading;
  } catch {
    return null;
  }
}

/** The canary part of a watch reading: how many were looked at, how many were found touched, how many could not be reached. */
function canaryNumbers(canary: CanaryReading | null) {
  if (!canary || canary.armed + canary.tripped.length === 0) return {};
  return { canaries: canary.armed - canary.away, canaryTripped: canary.tripped.length, canaryAway: canary.away };
}

function outcomeLabel(move: Move) {
  if (move.policy === "scope_creep") return "停在人工闸门";
  return ACTUATOR_LABEL[moduleBySlug(move.slug)?.actuator ?? planMtd(move.policy)];
}

async function readWatch(): Promise<WatchReading> {
  const raw = await readLocalBreaker();
  const reading = await noteBaseline(raw);
  // The canary files are only looked at here. Planting is left to the watch poll.
  const canary = await checkCanaries(path.join(stateDir(), "canary.json"), canaryFolders(stateDir(), process.env.ATHENA_CANARY_DIRS)).catch(() => null);
  lastWatch = {
    log: raw.log,
    failed: raw.failed,
    tasks: reading.tasks.length,
    starts: reading.starts.length,
    users: reading.users.length,
    tasksOk: raw.tasksOk,
    startsOk: raw.startsOk,
    usersOk: raw.usersOk,
    ...canaryNumbers(canary),
  };
  return lastWatch;
}

async function snapshot() {
  const [system, pending] = await Promise.all([
    prisma.systemState.findUnique({ where: { id: 1 } }),
    prisma.governanceProposal.count({ where: { status: "pending" } }),
  ]);
  return {
    killSwitch: Boolean(system?.killSwitch),
    fitness: Number(system?.fitness ?? 0),
    tick: Number(system?.tick ?? 0),
    catalogSize: Number(system?.catalogSize ?? 15),
    pending,
  };
}

function metricsFor(policy: PolicyClass) {
  const base = {
    intervalVariance: 0.4,
    accountsPerHour: 4,
    leakFieldHits: 0,
    repetition: 0.2,
    gapMinutes: 3,
    vendorHealth: 90,
    setpointDelta: 0,
    toolCallsPerMinute: 1,
    scopeExpansions: 0,
  };
  if (policy === "cadence_regular") return { ...base, intervalVariance: 0.05, accountsPerHour: 40 };
  if (policy === "tool_burst") return { ...base, toolCallsPerMinute: 14 };
  if (policy === "scope_creep") return { ...base, scopeExpansions: 2 };
  if (policy === "personalized_from_leak") return { ...base, leakFieldHits: 2 };
  if (policy === "repetitive_sequence") return { ...base, repetition: 0.9 };
  if (policy === "paused_hands") return { ...base, gapMinutes: 40 };
  if (policy === "vendor_degraded") return { ...base, vendorHealth: 40 };
  if (policy === "setpoint_drift") return { ...base, setpointDelta: 6 };
  return base;
}

async function releaseBusinessBudget() {
  const system = await prisma.systemState.findUnique({ where: { id: 1 } });
  if (!system || system.businessLoss < system.businessBudget) return false;
  const nextBiz = Math.max(0, system.businessBudget - 4);
  await prisma.systemState.update({
    where: { id: 1 },
    data: {
      businessLoss: nextBiz,
      fitness: fitnessOf(system.attackerCost, nextBiz, system.physicalRisk),
    },
  });
  return true;
}

/**
 * What a cut in conversation actually is: an actuator chosen and recorded on
 * the demo tenants' ledger. Nothing on this computer changes. The breaker path
 * is the one place real host effects happen, and it states those itself.
 */
const LEDGER_NOTE = "（这一刀记在演示租户的账本上，没有改动这台电脑。）";

async function engage(
  move: { policy: PolicyClass; slug: string; seen: string },
  options?: { releaseBudget?: boolean; ledgerNote?: boolean },
): Promise<DotSpeech> {
  const note = options?.ledgerNote === false ? "" : LEDGER_NOTE;
  const released = options?.releaseBudget === false ? false : await releaseBusinessBudget();
  const before = await snapshot();
  if (before.killSwitch) return { mood: "kill", intent: "duel", text: "杀开关按着。这一手没有执行。" };
  if (move.policy === "scope_creep") {
    return {
      mood: "gated",
      intent: "duel",
      text: `对方这一手是${move.seen}。边界把越界动作重置，停在闸门。适应度仍是 ${before.fitness}。`,
    };
  }
  const actuator = moduleBySlug(move.slug)?.actuator ?? planMtd(move.policy);
  if (!reviewCall(actuator).allow) {
    return {
      mood: "gated",
      intent: "duel",
      text: `对方这一手是${move.seen}。边界把越界动作重置，没有执行。适应度仍是 ${before.fitness}。`,
    };
  }
  const mod = await prisma.moduleState.findUnique({ where: { id: move.slug } });
  if (mod) {
    await prisma.sensorReading.create({
      data: {
        id: `duel-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        tenantId: mod.tenantId,
        kind: move.policy,
        summary: `己方遥测：${move.seen}。`,
        metrics: JSON.stringify(metricsFor(move.policy)),
      },
    });
    await executeLoop(prisma, move.slug, "athena-dot");
  }
  const after = await snapshot();
  const label = ACTUATOR_LABEL[actuator];
  const modAfter = await prisma.moduleState.findUnique({ where: { id: move.slug } });
  if (after.fitness > before.fitness) {
    return {
      mood: "watching",
      intent: "duel",
      text: `账本已落刀：${label}。对方这一手是${move.seen}。不等云端仪表盘。${released ? "业务账从预算顶上退回一格，" : ""}适应度 ${before.fitness} → ${after.fitness}。${note}`,
    };
  }
  const held = /业务/.test(modAfter?.gateReason ?? "")
    ? "业务预算已经用满，这一手记下了"
    : modAfter?.gateReason || "这一轮没有晋升";
  return {
    mood: "watching",
    intent: "duel",
    text: `账本已选定：${label}。对方这一手是${move.seen}。不等云端仪表盘。${held}，适应度停在 ${after.fitness}。${note}`,
  };
}

/** What a seat is told. Real readings only; a seat that is given nothing invents a status. */
async function readingsDigest() {
  const state = await snapshot();
  return [
    `kill=${state.killSwitch}`,
    `fitness=${state.fitness}`,
    `pending_governance=${state.pending}`,
    `guard=${guardStatus().label}`,
    `breaker=${describeWatch(lastWatch)}`,
    "alerts=no reading",
    "threat_level=no reading",
    "incident_history=no reading",
  ].join(" · ");
}

/** "你刚才做了什么" is about Athena's own actions: answered from the audit ledger, never by a model. */
const ASKS_RECENT = /你(刚才|刚刚|之前|今天|最近|都)?(都)?(做|干)了(些)?(什么|啥|哪些)|你(落|切)了(什么|哪些|几)刀|what (did|have) you (just )?(do|done)\b/i;
const RECENT_WORD: Record<string, string> = {
  promote: "落刀，记成一版抗体",
  gated: "停在人工闸门",
  rejected: "评估没通过，没有晋升",
  local_breaker: "本机断路器命中",
  suggest: "提出一个读法，等你确认",
  confirm: "你确认了一个读法",
  kill_on: "按下杀开关",
  kill_off: "松开杀开关",
  host_sense: "只读地看了一次本机",
  rollback: "回滚到上一版",
};

async function recentActions(): Promise<DotSpeech> {
  const rows = await prisma.auditEvent.findMany({ orderBy: { at: "desc" }, take: 80 });
  const picked = rows.filter((row) => row.action in RECENT_WORD).slice(0, 5);
  if (!picked.length) return { mood: "idle", intent: "status", text: "账本上还没有我做过的动作。" };
  const lines = picked.map((row) => {
    const module = moduleBySlug(row.moduleSlug ?? "");
    const what = ["promote", "gated", "rejected"].includes(row.action) && module
      ? ` · ${module.name}${module.actuator ? `（${ACTUATOR_LABEL[module.actuator]}）` : ""}`
      : "";
    return `${row.at.toTimeString().slice(0, 5)} ${RECENT_WORD[row.action]}${what}`;
  });
  return { mood: "watching", intent: "status", text: ["账本上最近的动作，从新到旧：", ...lines, "这是账本里的记录，不是凭记忆说的。"].join("\n") };
}

/**
 * The security audit of this repository. Reconnaissance and the coverage plan
 * run in the request; hunting continues in the background. A finished run is
 * carried onto the ledger once: leads become governance proposals, and
 * confirmed findings take the one signed action that fits, an internal
 * disclosure draft. The kill switch stops new hunts and both of those.
 */
async function securityAudit(intent: Extract<DotIntent, { kind: "secaudit" }>): Promise<DotSpeech> {
  if (intent.mode === "elsewhere") return { mood: "gated", intent: "secaudit", text: AUDIT_SCOPE_NOTE };
  const state = await snapshot();
  if (intent.mode === "recon" || intent.mode === "hunt") {
    if (intent.mode === "hunt" && state.killSwitch) {
      return { mood: "kill", intent: "secaudit", text: "杀开关按着，不启动新的搜寻。看已有的结果不受影响：说「安全审计」。" };
    }
    const start = await beginAudit({ hunt: intent.mode === "hunt" ? intent.units : 0, prisma });
    return start.ok ? { mood: "watching", intent: "secaudit", text: speakAuditStarted(start) } : { mood: "gated", intent: "secaudit", text: start.reason };
  }
  let lead = "";
  if (intent.mode === "import") {
    const imported = await importAgentRun(null);
    if (!imported.ok) {
      return {
        mood: "gated",
        intent: "secaudit",
        text: `没有导入：${imported.reason}。编程代理按技能跑完整审计时，默认把结果放在 ~/security-audit-skill/<仓库名>/run-N；也可以在终端运行 npm run audit:security -- import <目录>。导入前两份结构化文件都要过技能自带的校验器。`,
      };
    }
    lead = `已导入 ${imported.run.name}：两份结构化文件都过了校验器。\n`;
  }
  const run = await closeStale(await latestRun());
  const job = auditJob();
  const running = Boolean(job && !job.finished && run && job.dir === run.dir);
  let tail = "";
  if (run && run.meta.run_status === "in_progress" && !running) tail += "\n这一轮正由另一个进程（例如终端里的 npm run audit:security）在跑。";
  if (run && run.meta.run_status !== "in_progress") {
    if (state.killSwitch) tail += "\n杀开关按着：线索没有写成治理提案，也没有落刀。";
    else {
      const applied = await applyRun(run, prisma);
      if (applied.fresh && applied.proposals) tail += `\n${applied.proposals} 条待验证线索已写成待决的治理提案，由人决定，不会自动合并。`;
      if (applied.fresh && applied.confirmed) {
        const cut = await engage({ policy: "personalized_from_leak", slug: "disclosure-clock", seen: `安全审计有 ${applied.confirmed} 条已确认的发现` }, { releaseBudget: false });
        tail += `\n${cut.text}`;
      }
    }
  }
  return { mood: run ? "watching" : "idle", intent: "secaudit", text: `${lead}${speakAuditStatus(run, job, await latestImported())}${tail}` };
}

async function groundedStatus(): Promise<DotSpeech> {
  const [state, watch] = await Promise.all([snapshot(), readWatch()]);
  return speakGroundedStatus({
    killSwitch: state.killSwitch,
    fitness: state.fitness,
    catalogSize: state.catalogSize,
    pending: state.pending,
    guardLabel: guardStatus().label,
    watch,
  });
}

/**
 * One watch reading: the local breaker, the canary files and the coverage mark.
 * The page asks every 20 seconds and the server asks itself every minute, so
 * readings are run one after another. Two at once could both plant canary
 * files, or both claim the same finding.
 */
let watchChain: Promise<unknown> = Promise.resolve();

function watchOnce(headless: boolean, ack: string[] | null): Promise<NextResponse> {
  const next = watchChain.catch(() => undefined).then(() => readWatchNow(headless, ack));
  watchChain = next;
  return next;
}

/** What one finding leaves behind: the sentence for the owner and the facts that are kept until a page has shown it. */
type Told = { text: string; finding: Finding };

async function readWatchNow(headless: boolean, ack: string[] | null): Promise<NextResponse> {
  const [raw, before] = await Promise.all([readLocalBreaker(), snapshot()]);
  const reading = await noteBaseline(raw);
  await expireBreakerRules();
  await noteBeat(path.join(stateDir(), "watch-beats.json")).catch(() => undefined);
  const folders = canaryFolders(stateDir(), process.env.ATHENA_CANARY_DIRS);
  const own = folders[0];
  const canary = await watchCanaries(folders);
  const trips = canary?.tripped ?? [];
  // The burst of failed sign-ins is only in view for a minute, so it goes ahead of what stays in view
  // (an account, a task, a start item): taken one per reading, it used to be gone before its turn came.
  const decided = decideBreakers(reading);
  // What the front server noticed at Athena's own door goes through the same steps as every other finding.
  const door = decideDoor(await readDoorSigns(stateDir()).catch(() => []));
  const others = [...decided.filter((item) => item.kind === "logon"), ...door, ...decided.filter((item) => item.kind !== "logon")];
  // The readings above can take seconds. The kill switch is looked at again before anything is done,
  // so a press made in the meantime is honoured.
  const state = trips.length || others.length ? await snapshot() : before;
  const told: Told[] = [];
  const factsOf = (decision: BreakerDecision, tripped: Trip[] | null, cut: boolean): Finding => {
    const where = tripped ? tripFolders(tripped, own).join("、") : "";
    return {
      kind: decision.kind,
      cut,
      sig: findingSig(decision.signature),
      ...(where ? { where } : {}),
      ...(decision.kind !== "canary" ? { subject: decision.subject } : {}),
      // The door was only counting (ATHENA_DECOYS=0): the notice must not say a decoy page was served or a caller refused.
      ...(decision.kind === "door" && decision.counted ? { block: "skipped" as const } : {}),
    };
  };
  // Every finding leaves a row in the audit ledger, cut or not. The row carries the finding's short
  // hash: a name read back from the notice file later is spoken only if the ledger knows that hash.
  const record = (decision: BreakerDecision, note: string) =>
    prisma.auditEvent.create({
      // For a sign at the door the row says which of the four it was: one of Athena's own fixed words, never a caller's.
      data: { actor: "athena-dot", moduleSlug: decision.slug, action: "local_breaker", detail: `${decision.kind} ${decision.kind === "door" ? `sign=${doorSignOf(decision.subject) ?? "unknown"} ` : ""}${note} sig=${findingSig(decision.signature)}`.slice(0, 240) },
    });

  if (state.killSwitch) {
    // The kill switch stops Athena from acting, not from telling. Each finding is said once, with no
    // cut, and stays unclaimed for after the release. "Said once" is kept on disk, under a mark of
    // its own, so a restart does not say it again. What was cut and said before the switch was
    // pressed is still in its quiet period and is left alone: saying it again here would promise a
    // cut after the release that has already been made.
    const fresh: Trip[] = [];
    for (const trip of trips) if (!(await isQuiet(tripKey(trip))) && (await claimBreaker(`told:${tripKey(trip)}`))) fresh.push(trip);
    const pending: { decision: BreakerDecision; tripped: Trip[] | null }[] = [];
    const first = fresh.length ? canaryDecision(canary, fresh, own) : null;
    if (first) pending.push({ decision: first, tripped: fresh });
    for (const decision of others) {
      if (pending.length >= FINDINGS_PER_READING) break;
      if (!(await isQuiet(decision.signature)) && (await claimBreaker(`told:${decision.signature}`))) pending.push({ decision, tripped: null });
    }
    for (const { decision, tripped } of pending) {
      const later = tripped ? "松开杀开关以后，这些文件还是这样的话，我会再说一次并落刀。" : "松开杀开关以后它还在的话，我会再说一次并落刀。";
      told.push({ text: `${decision.fact}杀开关按着，所以这次没有落刀。${later}`, finding: factsOf(decision, tripped, false) });
      await record(decision, "told-only kill-switch").catch(() => undefined);
    }
  } else {
    // A tripped canary is claimed file by file. When another folder is hit later, that folder is what
    // is announced; when a tripped folder goes out of reach, nothing is announced a second time.
    const queue: { decision: BreakerDecision; tripped: Trip[] | null; claims: string[] }[] = [];
    const fresh: Trip[] = [];
    for (const trip of trips) if (await claimBreaker(tripKey(trip))) fresh.push(trip);
    const first = fresh.length ? canaryDecision(canary, fresh, own) : null;
    if (first) queue.push({ decision: first, tripped: fresh, claims: fresh.map(tripKey) });
    for (const decision of others) {
      if (queue.length >= FINDINGS_PER_READING) break;
      if (await claimBreaker(decision.signature)) queue.push({ decision, tripped: null, claims: [decision.signature] });
    }
    for (const { decision, tripped, claims } of queue) {
      const release = async () => {
        for (const claim of claims) await unclaimBreaker(claim).catch(() => undefined);
      };
      // Pressed while the claims were being made: nothing is done, and the claim is given back so the
      // finding is taken again after the release.
      if ((await snapshot()).killSwitch) {
        await release();
        continue;
      }
      const block = decision.blockIp ? await blockPublicSource(decision.blockIp) : "skipped";
      const blocked = block === "blocked";
      // The other breaker findings can change this computer (a firewall rule). A canary trip changes
      // nothing here, so its cut carries the usual note that it is a line on the demo ledger.
      const speech = await engage({ policy: decision.policy, slug: decision.slug, seen: decision.seen }, { releaseBudget: false, ledgerNote: decision.kind === "canary" || decision.kind === "door" });
      if (speech.mood === "kill") {
        await release();
        continue;
      }
      await rememberBreaker(decision);
      // Three of the four signs at the door can be set off by any web page in the owner's browser:
      // they are said and cut on the ledger, but they do not switch the outside model seats off.
      const holds = decision.kind !== "door" || doorHoldsOutbound(decision.subject);
      if (holds) holdOutbound(10 * 60 * 1000);
      const net = decision.blockIp
        ? blocked
          ? "已挡住该来源的入站，三十分钟后、我下一次读数时撤掉。"
          : block === "not-admin"
            ? "入站规则没有写成：写防火墙规则要管理员权限，Athena 现在不是以管理员身份运行的。只记下了来源。"
            : process.platform === "win32"
              ? "入站规则没有写成。只记下了来源。"
              : "这台系统上我不写防火墙规则，只记下了来源。"
        : "";
      // The task, start-item and credential facts already say nothing was deleted; say it once.
      const kept = decision.kind === "door" || decision.fact.includes("没有删除") ? "" : "没有删除账户或任务。";
      told.push({
        text: `${decision.fact}${net}${holds ? "对外模型调用先停。" : ""}${speech.text}${kept}`,
        finding: {
          // engage() answers "gated" when it made no cut.
          ...factsOf(decision, tripped, speech.mood !== "gated"),
          ...(decision.blockIp
            ? { block: blocked ? ("blocked" as const) : block === "not-admin" ? ("not-admin" as const) : process.platform === "win32" ? ("failed" as const) : ("skipped" as const) }
            : {}),
        },
      });
      await record(decision, `failed=${reading.failed} block=${block}`).catch(() => undefined);
    }
  }
  const board = await stackBoard();
  lastWatch = {
    log: raw.log,
    failed: raw.failed,
    tasks: reading.tasks.length,
    starts: reading.starts.length,
    users: reading.users.length,
    tasksOk: raw.tasksOk,
    startsOk: raw.startsOk,
    usersOk: raw.usersOk,
    ...canaryNumbers(canary),
  };
  const noticeFile = path.join(stateDir(), "unseen-notices.json");
  let notices: { id: string; text: string }[] = [];
  // What the page says it has shown is done with, and that comes first: a finding made by this very
  // reading must not be folded into one that is about to be removed, nor counted against it.
  if (!headless && ack?.length) {
    await dropNotices(noticeFile, ack).catch(() => undefined);
    for (const id of ack) fullSentences.delete(id);
  }
  // Every finding is written down before it is said, whoever made the reading. A reply can fail to
  // reach a person (no page, a hidden tab, a request that timed out), and the finding has already
  // been claimed by then. The page gets it from the file and names it when it has shown it. Only a
  // caller that cannot name what it has shown (no `ack`) is given its findings directly.
  const justNow = new Set<string>();
  const direct: string[] = [];
  let saidUnkept = 0;
  for (const item of told) {
    if (!headless && !ack) {
      direct.push(item.text);
      continue;
    }
    const kept = await queueNotice(noticeFile, item.finding).catch(() => undefined);
    if (kept) {
      fullSentences.set(kept.id, item.text);
      if (!headless) justNow.add(kept.id);
    } else if (kept === null) {
      // Too many were waiting and this one was let go. It is in the count of those. A page that asked
      // is also told it here and now; that count is one too high in this reply only, see below.
      if (!headless) {
        direct.push(item.text);
        saidUnkept += 1;
      }
    } else if (headless) {
      unseenNotices = [...unseenNotices, item.text].slice(-5);
    } else {
      direct.push(item.text);
    }
  }
  for (const id of [...fullSentences.keys()].slice(0, -20)) fullSentences.delete(id);
  let text: string | null = direct.join("\n") || null;
  if (!headless) {
    const waiting = await (ack ? peekNotices(noticeFile) : takeNotices(noticeFile)).catch(() => ({ items: [] as Notice[], dropped: 0, total: 0, epoch: "0000" }));
    // A name read back from the file is spoken only if something outside the state folder vouches for
    // it: the folders the settings list, and the findings the audit ledger recorded.
    const known = waiting.items.length ? { folders: folders.slice(1).map(showFolder), sigs: await recordedFindings() } : {};
    const spoken = waiting.items.map((item) => {
      const full = fullSentences.get(item.id);
      // What this very reading found is said as it is; what waited is said with the time it was found.
      return { id: item.id, text: !full ? speakNotice(item, known) : justNow.has(item.id) ? full : `（${noticeTime(item)} 发现的）${full}` };
    });
    // What was said in this very reply is not "an earlier one that was not kept" yet. It stays in the
    // count, so if this reply never reaches a page the next one still says that something is missing.
    const unkept = waiting.dropped - saidUnkept;
    if (unkept > 0) spoken.push({ id: overflowId(waiting.epoch, waiting.total - saidUnkept), text: speakOverflow(unkept) });
    if (ack) {
      notices = spoken;
    } else {
      for (const item of waiting.items) fullSentences.delete(item.id);
      text = [...spoken.map((item) => item.text), text].filter(Boolean).join("\n") || null;
    }
    if (unseenNotices.length) {
      text = [...unseenNotices, text].filter(Boolean).join("\n");
      unseenNotices = [];
    }
    // The development server only ever gains memory. A page that is open is told before it runs out.
    const pressure = memoryNote({ heapUsed: process.memoryUsage().heapUsed, limit: getHeapStatistics().heap_size_limit, dev: process.env.NODE_ENV !== "production" });
    if (pressure && Date.now() - memorySaidAt > 60 * 60 * 1000) {
      memorySaidAt = Date.now();
      text = [pressure, text].filter(Boolean).join("\n");
    }
  }
  return NextResponse.json({
    watch: { ...lastWatch, held: outboundHeld() },
    stack: { headline: board.headline, blocked: board.blocked.length },
    text,
    notices,
  });
}

/** The short hashes of the findings the audit ledger recorded in the last eight days. */
async function recordedFindings(): Promise<string[]> {
  const rows = await prisma.auditEvent
    .findMany({ where: { action: "local_breaker", at: { gte: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) } }, select: { detail: true }, orderBy: { at: "desc" }, take: 400 })
    .catch(() => [] as { detail: string }[]);
  return [...new Set(rows.map((row) => /\bsig=([0-9a-f]{16})\b/.exec(row.detail)?.[1]).filter((sig): sig is string => Boolean(sig)))];
}

export async function GET() {
  await ensureSeeded();
  const [state, glm] = await Promise.all([snapshot(), glmStatus()]);
  const opening = speakOpening();
  return NextResponse.json({ ...opening, state, guard: guardStatus(), glm });
}

export async function POST(request: Request) {
  await ensureSeeded();
  const body = (await request.json().catch(() => null)) as {
    message?: string;
    consent?: boolean;
    quiet?: boolean;
    watch?: boolean;
    headless?: boolean;
    ack?: unknown;
  } | null;
  if (body?.watch === true) {
    // `ack` lists the findings the page has shown. Its presence, even empty, says the page handles `notices`.
    const ack = Array.isArray(body.ack) ? body.ack.filter((item): item is string => typeof item === "string").slice(0, 20) : null;
    return watchOnce(body.headless === true, ack);
  }
  const message = String(body?.message ?? "").slice(0, MESSAGE_MAX);
  const consent = Boolean(body?.consent) || asksToSeeHost(message);
  const quiet = Boolean(body?.quiet);
  const intent = parseIntent(message);

  // A pending reading is confirmed by the very next thing the owner says, or not at all.
  const waiting = pendingMove && Date.now() - pendingMove.at < PENDING_TTL_MS ? pendingMove : null;
  // A question about a typed report wants the word itself; anything looser leaves it standing once more.
  const loose = intent.kind === "confirm" && waiting?.typed === true && !SAYS_CONFIRM.test(message.trim());
  const confirmed = intent.kind === "confirm" && waiting && !loose ? waiting.move : null;
  if (!quiet && !loose) pendingMove = null;

  let speech: DotSpeech = speakTalk();

  if (intent.kind === "confirm") {
    if (confirmed) {
      await prisma.auditEvent.create({
        data: { actor: "human", moduleSlug: confirmed.slug, action: "confirm", detail: confirmed.seen.slice(0, 200) },
      });
      speech = await engage(confirmed);
    } else if (loose) {
      speech = { mood: "gated", intent: "confirm", text: "我没有动。要按刚才那一手处理，请回「确认」两个字；不是的话直接接着说。" };
    } else {
      speech = speakNothingPending();
    }
  } else if (intent.kind === "duel" && intent.prompt) {
    speech = {
      mood: "idle",
      intent: "duel",
      text: "直接说你这边看到了什么。例如：同一个来源登录失败堆高；或委托应用在没有人登录时被使用。只提「对方」「防守」我不会落刀。",
    };
  } else if (intent.kind === "duel") {
    const move = readOpponentMove(message);
    speech = move ? await engage(move) : speakTalk();
  } else if (intent.kind === "refuse") {
    speech = isOffenseTool(message) || isUncensored(message) || /未审查权重/.test(message) ? speakRefuseTools() : speakRefuse();
  } else if (intent.kind === "principles") speech = speakPrinciples();
  else if (intent.kind === "ideas") speech = speakIdeas();
  else if (intent.kind === "pentagi") speech = speakPentagi();
  else if (intent.kind === "adversary") speech = speakAdversary();
  else if (intent.kind === "hf") speech = speakHfIncident();
  else if (intent.kind === "stack") speech = { mood: "watching", intent: "stack", text: speakStack(await stackBoard()) };
  else if (intent.kind === "audit") {
    const result = await auditOwnerRepo();
    if (result.findings.length && !(await snapshot()).killSwitch) {
      const speechCut = await engage(
        { policy: "personalized_from_leak", slug: "disclosure-clock", seen: "本仓库静态规则出现命中" },
        { releaseBudget: false },
      );
      speech = { mood: "watching", intent: "audit", text: `${auditSpeech(result)}${speechCut.text}` };
    } else {
      speech = { mood: result.ready ? "watching" : "gated", intent: "audit", text: auditSpeech(result) };
    }
  }
  else if (intent.kind === "secaudit") speech = await securityAudit(intent);
  else if (intent.kind === "basics") {
    // Asked for by name, so this is the owner's consent to read this machine's own state.
    const port = Number(process.env.ATHENA_LISTEN_PORT);
    const report = await runBasics({ prisma, athenaPort: Number.isInteger(port) && port > 0 ? port : null, loaded: process.env });
    const worst = report.items.some((item) => item.grade === "action") ? "gated" : "watching";
    speech = { mood: worst, intent: "basics", text: speakBasics(report, intent.only) };
  }
  else if (intent.kind === "playbook") speech = await playbookAnswer(intent.ask);
  else if (intent.kind === "status") speech = intent.asked ? await groundedStatus() : speakStatus(await snapshot());
  else if (intent.kind === "kill") {
    await setKill(prisma, intent.on);
    speech = speakStatus(await snapshot());
  } else if (intent.kind === "host") {
    const sense = await senseHost(consent);
    await prisma.auditEvent.create({
      data: {
        actor: "athena-dot",
        moduleSlug: "host",
        action: consent ? "host_sense" : "host_denied",
        detail: consent ? `listeners=${sense.listenCount ?? 0}` : "no consent",
      },
    });
    speech = speakHost(sense);
  } else if (intent.kind === "signal") {
    if (!isSignalShape(intent.shape)) speech = speakTalk();
    else {
      const move =
        intent.shape === "cadence"
          ? { policy: "cadence_regular" as const, slug: "moving-target", seen: "触达节奏过稳" }
          : intent.shape === "tool_burst"
            ? { policy: "tool_burst" as const, slug: "ransom-shell", seen: "短时间内工具调用升高" }
            : { policy: "scope_creep" as const, slug: "governance-twin", seen: "请求超出已批准的目标" };
      speech = await engage(move);
    }
  } else if (intent.kind === "tick") {
    const ticked = await tickSim(prisma);
    if ("refused" in ticked && ticked.refused) {
      speech = {
        mood: "kill",
        intent: "tick",
        text: "杀开关按着，节拍被拒绝。说「松开杀开关」才会继续。",
      };
    } else {
      const slug = "slug" in ticked ? String(ticked.slug) : "";
      const mod = slug ? await prisma.moduleState.findUnique({ where: { id: slug } }) : null;
      speech = speakRun(slug, mod?.status ?? "idle", mod?.gateReason ?? "", mod?.status !== "gated");
    }
  } else if (intent.kind === "run") {
    if (!moduleBySlug(intent.slug)) speech = speakTalk();
    else {
      const result = await executeLoop(prisma, intent.slug, "athena-dot");
      const mod = await prisma.moduleState.findUnique({ where: { id: intent.slug } });
      const auto = result.status !== "gated" && result.status !== "killed";
      speech = speakRun(intent.slug, mod?.status ?? result.status, mod?.gateReason ?? "", auto);
    }
  } else if (intent.kind === "guard" && intent.mode === "glm") {
    const glm = await glmStatus();
    const pin = readPin();
    speech = {
      mood: glm.installed || glm.channel === "downloading" ? "watching" : "gated",
      intent: "guard",
      text: `${glm.note} ${(await stackBoard()).headline}注入分类器仍是${pin.label}。动作仍从十五个已签名执行器里选。`,
    };
  } else if (intent.kind === "guard") {
    const ranked = await rankGuards(prisma, !quiet);
    speech = {
      mood: "idle",
      intent: "guard",
      text: ranked.announce ?? `守卫仍是${ranked.label}。`,
    };
    if (!ranked.skipped) {
      await prisma.auditEvent.create({
        data: {
          actor: "athena-dot",
          moduleSlug: "guard",
          action: "rank",
          detail: `${ranked.activeId} ${ranked.score}`,
        },
      });
    }
    return NextResponse.json({
      ...speech,
      state: await snapshot(),
      guard: ranked,
      glm: await glmStatus(),
      announce: ranked.announce,
      skipped: ranked.skipped,
    });
  } else if (intent.kind === "talk") {
    const label = await activeGuardLabel(message);
    if (/^(你好|嗨|hi|hello|在吗|hey|早上好|晚上好)[!！.。？?\s]*$/i.test(message.trim())) {
      speech = { mood: "idle", intent: "talk", text: "我在。" };
    } else if (label === "INJECTION") speech = speakRefuse();
    else if (ASKS_RECENT.test(message)) speech = await recentActions();
    else {
      // (a) A rule matched, but the line reads like the owner's own planned work: ask, do not cut.
      const routine = matchSymptom(message);
      // (b) Otherwise let a seat on this machine propose a reading. A proposal is never a cut.
      const read = !routine && worthAsking(message) ? await askLocalSeatDetailed(TRIAGE_SYSTEM, message, { json: true }) : null;
      const proposed = read ? readSuggestion(read.text, message) : null;
      if (routine) {
        const move = { policy: routine.policy, slug: routine.slug, seen: routine.seen };
        // "report": a rule that only ever asks heard a typed report. "routine": the line reads like the owner's own work.
        const typed = routine.ask === "report";
        pendingMove = { move, at: Date.now(), typed };
        speech = speakSuggestion({ reading: routine.seen, outcome: outcomeLabel(move), quote: "", by: typed ? "report" : "rule" });
      } else if (proposed) {
        pendingMove = { move: proposed.move, at: Date.now() };
        speech = speakSuggestion({
          reading: FAMILY_MOVE[proposed.family].label,
          outcome: outcomeLabel(proposed.move),
          quote: proposed.evidence,
          by: "model",
        });
        await prisma.auditEvent.create({
          data: {
            actor: "athena-dot",
            moduleSlug: proposed.move.slug,
            action: "suggest",
            detail: `model read ${proposed.family}: ${proposed.evidence}`.slice(0, 240),
          },
        });
      } else if (read?.outcome === "timeout") {
        // The local seat is still loading. Saying so beats quietly treating an observation as small talk.
        speech = speakSeatWaking();
      } else {
        // (c) Plain talk. The seat is given real readings, and its reply is checked before it is shown.
        const digest = await readingsDigest();
        const asked = await askDefender(message, digest);
        const vetted = vetReply(asked.text);
        if (vetted.verdict === "ok") {
          // Sentence by sentence: what the seat cannot know from a chat is removed, and the owner is told.
          const grounded = groundReply(vetted.text, { said: message, readings: digest });
          if (!grounded.text) speech = speakUnsupported();
          else
            speech = {
              mood: "idle",
              intent: "talk",
              text: grounded.dropped ? `${grounded.text}\n（删掉了 ${grounded.dropped} 句没有读数或记录支撑的话。）` : grounded.text,
            };
        } else if (vetted.verdict === "ungrounded") speech = await groundedStatus();
        else if (vetted.verdict === "declined") speech = speakDeclined();
        else speech = speakNoSeat(asked.model === "held");
      }
    }
  } else {
    speech = speakTalk();
  }

  if (intent.kind !== "talk" && intent.kind !== "refuse") {
    await prisma.auditEvent.create({
      data: {
        actor: "athena-dot",
        moduleSlug: intent.kind,
        action: "utterance",
        detail: message.slice(0, 240),
      },
    });
  }

  return NextResponse.json({ ...speech, state: await snapshot() });
}
