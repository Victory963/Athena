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
import { AUDIT_SCOPE_NOTE, applyRun, auditJob, beginAudit, closeStale, importAgentRun, latestImported, latestRun, speakAuditStarted, speakAuditStatus } from "@/lib/os/security-audit";
import { groundReply, vetReply } from "@/lib/os/prompt-rules";
import { FAMILY_MOVE, TRIAGE_SYSTEM, matchSymptom, readSuggestion, worthAsking, type Move } from "@/lib/os/triage";
import {
  blockPublicSource,
  claimBreaker,
  decideBreaker,
  expireBreakerRules,
  holdOutbound,
  noteBaseline,
  outboundHeld,
  readLocalBreaker,
  rememberBreaker,
} from "@/lib/os/local-breaker";
import { readOpponentMove, reviewCall } from "@/lib/os/upgrade";
import { ACTUATOR_LABEL, fitnessOf, planMtd, type PolicyClass } from "@/lib/os/constitution";

export const dynamic = "force-dynamic";

/**
 * A reading waiting for the owner's "确认". It is the only way a rule match on
 * a routine-sounding line, or any reading proposed by a model, can become a
 * cut. It lapses after three minutes or as soon as the owner says anything else.
 */
let pendingMove: { move: Move; at: number } | null = null;
const PENDING_TTL_MS = 3 * 60 * 1000;

/** The last breaker reading, kept so a status answer and a seat's prompt carry real numbers. */
let lastWatch: WatchReading | null = null;

function outcomeLabel(move: Move) {
  if (move.policy === "scope_creep") return "停在人工闸门";
  return ACTUATOR_LABEL[moduleBySlug(move.slug)?.actuator ?? planMtd(move.policy)];
}

async function readWatch(): Promise<WatchReading> {
  const raw = await readLocalBreaker();
  const reading = await noteBaseline(raw);
  lastWatch = {
    log: raw.log,
    failed: raw.failed,
    tasks: reading.tasks.length,
    starts: reading.starts.length,
    users: reading.users.length,
    tasksOk: raw.tasksOk,
    startsOk: raw.startsOk,
    usersOk: raw.usersOk,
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
  } | null;
  if (body?.watch === true) {
    const [raw, state] = await Promise.all([readLocalBreaker(), snapshot()]);
    const reading = await noteBaseline(raw);
    await expireBreakerRules();
    const decision = decideBreaker(reading);
    let text: string | null = null;
    if (decision && !state.killSwitch && (await claimBreaker(decision.signature))) {
      await rememberBreaker(decision);
      holdOutbound(10 * 60 * 1000);
      const block = decision.blockIp ? await blockPublicSource(decision.blockIp) : "skipped";
      const blocked = block === "blocked";
      const speech = await engage(
        { policy: decision.policy, slug: decision.slug, seen: decision.seen },
        { releaseBudget: false, ledgerNote: false },
      );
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
      const kept = decision.fact.includes("没有删除") ? "" : "没有删除账户或任务。";
      text = `${decision.fact}${net}对外模型调用先停。${speech.text}${kept}`;
      await prisma.auditEvent.create({
        data: {
          actor: "athena-dot",
          moduleSlug: decision.slug,
          action: "local_breaker",
          detail: `${decision.kind} failed=${reading.failed} block=${block}`,
        },
      });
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
    };
    return NextResponse.json({
      watch: { ...lastWatch, held: outboundHeld() },
      stack: { headline: board.headline, blocked: board.blocked.length },
      text,
    });
  }
  const message = String(body?.message ?? "");
  const consent = Boolean(body?.consent) || asksToSeeHost(message);
  const quiet = Boolean(body?.quiet);
  const intent = parseIntent(message);

  // A pending reading is confirmed by the very next thing the owner says, or not at all.
  const confirmed =
    intent.kind === "confirm" && pendingMove && Date.now() - pendingMove.at < PENDING_TTL_MS ? pendingMove.move : null;
  if (!quiet) pendingMove = null;

  let speech: DotSpeech = speakTalk();

  if (intent.kind === "confirm") {
    if (confirmed) {
      await prisma.auditEvent.create({
        data: { actor: "human", moduleSlug: confirmed.slug, action: "confirm", detail: confirmed.seen.slice(0, 200) },
      });
      speech = await engage(confirmed);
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
        pendingMove = { move, at: Date.now() };
        speech = speakSuggestion({ reading: routine.seen, outcome: outcomeLabel(move), quote: "", by: "rule" });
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
