import { lstat, readdir, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import type { PrismaClient } from "@prisma/client";
import { stackBoard } from "@/lib/os/model-stack";
import { agentId, huntUnit, type askLocalJson } from "./hunt";
import { countByStatus, defer, huntingOrder, seedUnits, type Unit } from "./ledger";
import { architectureSummary, reconRepo, type Inventory } from "./recon";
import { createRun, finalizeRun, importRun, latestRun, listRuns, loadRun, readJson, saveFindings, saveLedger, saveMeta, type Finding, type RunSummary } from "./run";
import { verifySkill } from "./skill";

/**
 * Athena's security audit of its own repository, following the vendored
 * Cloudflare security-audit-skill: reconnaissance, a deterministic coverage
 * ledger, coverage-led hunting, independent verification of every candidate,
 * and structured records checked by the skill's own validators.
 *
 * What it is not: it adds no actuator and no tool. It reads this repository
 * only, executes nothing from it, contacts nothing, and the model seat it
 * asks is on this machine. A record becomes one of the fifteen signed actions
 * only through the same path a Semgrep hit takes (an internal disclosure
 * draft on the demo ledger); a lead becomes a governance proposal for a human.
 */
export type AuditJob = { name: string; dir: string; total: number; done: number; finished: boolean; seat: string; note: string };

let job: AuditJob | null = null;
/** Set synchronously while a run is being created, so two requests at once cannot both start hunting. */
let starting = false;

export function auditJob(): AuditJob | null {
  return job;
}

const LOCK = "athena-lock.json";

/** A hunt in another process (the terminal command) keeps a lock with its pid and a heartbeat in the run folder. */
async function liveElsewhere(dir: string): Promise<boolean> {
  const lock = await readJson<{ pid?: unknown; beat?: unknown }>(path.join(dir, LOCK), 4096);
  if (!lock || !Number.isInteger(lock.pid)) return false;
  const beat = Date.parse(String(lock.beat ?? ""));
  if (!Number.isFinite(beat) || Date.now() - beat > 60 * 60_000) return false;
  try {
    process.kill(lock.pid as number, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * A run left `in_progress` by a service that stopped is closed as incomplete,
 * so its ledger never claims work that is not happening. A run that is still
 * hunting, in this process or another, is left alone.
 */
export async function closeStale(run: RunSummary | null, root = process.cwd()): Promise<RunSummary | null> {
  if (!run || run.meta.run_status !== "in_progress") return run;
  if (job && !job.finished && job.dir === run.dir) return run;
  if (await liveElsewhere(run.dir)) return run;
  const units = await readJson<Unit[]>(path.join(run.dir, "coverage-ledger.json"));
  const findings = await readJson<Finding[]>(path.join(run.dir, "findings.json"));
  if (!Array.isArray(units) || !Array.isArray(findings)) return run;
  await finalizeRun({ root, dir: run.dir, meta: run.meta, units, findings, inventory: null, deferReason: "the service stopped before this unit was reached", incompleteReason: "the service stopped during the run" });
  await rm(path.join(run.dir, LOCK), { force: true }).catch(() => undefined);
  return loadRun(run.dir);
}

/** The model seat on this machine that hunting may ask: the light seat first, then any other local one. */
export async function localAuditSeat(): Promise<string | null> {
  const board = await stackBoard();
  const local = board.seats.filter((row) => row.via === "ollama" && row.localName);
  return (local.find((row) => row.id === "qwen3.8-27b") ?? local[0])?.localName ?? null;
}

export type PriorRecords = { leads: Set<string>; confirmed: Set<string>; rejected: Set<string> };

/**
 * Mark what an earlier run of the same repository already recorded
 * (RECONNAISSANCE.md, "Prior-run input"). Prior states are priority input and
 * never suppress current work. A unit whose candidate was never validated is
 * still unsettled, so it counts as blocked, not as reviewed.
 */
export function applyPrior(units: Unit[], prior: Unit[] | null, records: PriorRecords, sameSource: boolean) {
  if (!prior) return;
  const before = new Map(prior.map((unit) => [unit.coverage_id, unit]));
  const reviewed = (unit: Unit) => {
    unit.prior_status = sameSource ? "prior_covered_same_source" : "prior_covered_changed_source";
    // A same-source unit that was already reviewed waits behind everything not yet reviewed.
    if (sameSource) unit.athena_rank += 3;
  };
  for (const unit of units) {
    const old = before.get(unit.coverage_id);
    if (!old) unit.prior_status = "new";
    else if (old.status === "deferred" || old.status === "planned" || old.status === "in_progress") unit.prior_status = "prior_deferred";
    else if (old.status === "blocked") unit.prior_status = "prior_blocked";
    else if (old.status === "out_of_scope") unit.prior_status = "prior_out_of_scope";
    else if (old.status === "candidate") {
      const prints = old.result_fingerprints;
      if (prints.some((print) => records.confirmed.has(print))) unit.prior_status = sameSource ? "prior_confirmed_same_source" : "prior_confirmed_changed_source";
      else if (prints.some((print) => records.leads.has(print))) unit.prior_status = "prior_needs_validation";
      else if (prints.length && prints.every((print) => records.rejected.has(print))) reviewed(unit);
      else unit.prior_status = "prior_blocked";
    } else reviewed(unit);
  }
}

export type AuditStart =
  | { ok: false; reason: string }
  | { ok: true; name: string; dir: string; inventory: Inventory; units: number; hunting: number; seat: string | null; ledgerOk: boolean; done?: Promise<void> };

/**
 * Start a run: reconnaissance and the coverage ledger happen now; hunting, if
 * asked for and a local seat is on duty, continues in the background unless
 * `wait` is set. One run at a time.
 */
export async function beginAudit(options: {
  hunt: number;
  root?: string;
  wait?: boolean;
  seat?: string | null;
  ask?: typeof askLocalJson;
  prisma?: PrismaClient;
  /** Where runs are kept. Defaults to .cache/security-audit/<repo>; tests use a temporary folder. */
  home?: string;
}): Promise<AuditStart> {
  const root = options.root ?? process.cwd();
  if (job && !job.finished) return { ok: false, reason: `上一轮（${job.name}）还在搜寻：${job.done}/${job.total}。` };
  if (starting) return { ok: false, reason: "另一轮正在开始，稍后再说「安全审计」看结果。" };
  starting = true;
  try {
    return await startAudit(options, root);
  } finally {
    starting = false;
  }
}

async function startAudit(options: Parameters<typeof beginAudit>[0], root: string): Promise<AuditStart> {
  const skill = await verifySkill(root);
  if (!skill.ok) return { ok: false, reason: `仓库里的 security-audit-skill 没有通过完整性核对（${skill.reason}），这一轮不跑。` };
  const inventory = await reconRepo(root);
  const units = seedUnits(inventory);
  const priorRun = await closeStale(await latestRun(root, options.home), root);
  if (priorRun) {
    const priorUnits = await readJson<Unit[]>(path.join(priorRun.dir, "coverage-ledger.json"));
    const prints = (list: Finding[]) => new Set(list.map((item) => item.fingerprint));
    applyPrior(units, priorUnits, { leads: prints(priorRun.leads), confirmed: prints(priorRun.confirmed), rejected: prints(priorRun.rejected) }, Boolean(inventory.sourceRef.commit) && priorRun.meta.source_ref?.commit === inventory.sourceRef.commit);
  }
  const seat = options.seat === undefined ? await localAuditSeat() : options.seat;
  const order = huntingOrder(units);
  const hunting = seat ? Math.max(0, Math.min(options.hunt, order.length)) : 0;
  const architecture = architectureSummary(inventory);
  const created = await createRun({
    root,
    home: options.home,
    inventory,
    units,
    architecture,
    budget: hunting * 5,
    athena: { mode: "in-app, source only, nothing executed", seat: seat ?? "none", hunted: hunting, spent: 0, verifier_independence: "a fresh request to the same local model, without the hunter's conversation" },
  });
  const name = path.basename(created.dir);
  const findings: Finding[] = [];
  const finish = async (deferReason: string, incompleteReason?: string) => {
    await finalizeRun({ root, dir: created.dir, meta: created.meta, units, findings, inventory, deferReason, incompleteReason });
    if (options.prisma) {
      const counts = countByStatus(units);
      await options.prisma.auditEvent
        .create({ data: { actor: "athena-dot", moduleSlug: "disclosure-clock", action: "security_audit", detail: `${name}: units ${units.length}, covered ${counts.covered}, candidate ${counts.candidate}, blocked ${counts.blocked}, deferred ${counts.deferred}, leads ${findings.filter((item) => item.verdict === "needs_validation").length}`.slice(0, 240) } })
        .catch(() => undefined);
    }
  };
  if (!created.ledger.ok) {
    await finish("the coverage ledger did not validate, so nothing was assigned", "coverage ledger failed validation");
    return { ok: false, reason: `覆盖台账没有通过校验：${created.ledger.text.slice(0, 160)}` };
  }
  if (!hunting) {
    await finish(seat ? "hunting was not requested for this run: reconnaissance and the coverage plan only" : "no model seat is on duty on this machine, and hunting needs one");
    return { ok: true, name, dir: created.dir, inventory, units: units.length, hunting: 0, seat, ledgerOk: true };
  }
  const model = seat as string;
  job = { name, dir: created.dir, total: hunting, done: 0, finished: false, seat: model, note: "" };
  const current = job;
  const lock = path.join(created.dir, LOCK);
  const beat = () => writeFile(lock, JSON.stringify({ pid: process.pid, beat: new Date().toISOString() }), "utf8").catch(() => undefined);
  await beat();
  const work = (async () => {
    let spent = 0;
    let incomplete: string | undefined;
    let verifiers = 0;
    try {
      for (const [index, unit] of order.slice(0, hunting).entries()) {
        if (options.prisma) {
          const state = await options.prisma.systemState.findUnique({ where: { id: 1 } }).catch(() => null);
          if (state?.killSwitch) {
            incomplete = "the kill switch was pressed during the run";
            break;
          }
        }
        await beat();
        const owner = agentId("hunt", model, index + 1);
        unit.status = "in_progress";
        unit.agent_id = owner;
        await saveLedger(created.dir, units, root);
        const result = await huntUnit({ root, unit, architecture, model, owner, verifier: () => agentId("verify", model, (verifiers += 1)), ask: options.ask });
        spent += result.calls;
        if (!result.outcome) {
          defer(unit, "the local seat returned no valid structured result for this unit");
        } else {
          const checks = [...result.outcome.checks, ...result.verifierChecks];
          unit.status = result.outcome.disposition;
          unit.local_checks = checks;
          unit.reviewed_paths = [...new Set(checks.flatMap((check) => check.reviewed_paths))].sort();
          unit.result_fingerprints = result.outcome.disposition === "candidate" ? [...new Set(result.outcome.candidates.map((item) => item.fingerprint))].sort() : [];
          unit.unresolved = result.outcome.disposition === "covered" ? [] : [...result.outcome.unresolved, ...result.unvalidated.map((print) => `candidate ${print} was not validated: the verifier returned no valid decision`)];
          if (result.outcome.hardening.length) (unit as Unit & { athena_hardening?: string[] }).athena_hardening = result.outcome.hardening;
          for (const record of result.records) if (!findings.some((item) => item.fingerprint === record.fingerprint)) findings.push(record);
          if (result.unvalidated.length) incomplete = "candidate validation is incomplete: a verifier returned no valid decision";
        }
        current.done = index + 1;
        (created.meta.athena as Record<string, unknown>).spent = spent;
        await saveMeta(created.dir, created.meta);
        await saveLedger(created.dir, units, root);
        await saveFindings(created.dir, findings, root);
      }
    } catch (error) {
      incomplete = `the run stopped on an error: ${error instanceof Error ? error.message.slice(0, 120) : "unknown"}`;
    }
    await finish("not reached in this run: the hunting budget did not cover this unit (budget_cannot_reserve_critics_and_validation)", incomplete);
    await rm(lock, { force: true }).catch(() => undefined);
    current.finished = true;
    current.note = incomplete ?? "";
  })();
  if (options.wait) await work;
  else void work.catch(() => {
    current.finished = true;
  });
  return { ok: true, name, dir: created.dir, inventory, units: units.length, hunting, seat, ledgerOk: true, done: work };
}

type Applied = { at: string; cut: boolean; proposals: number };

/**
 * Carry a finished run onto Athena's own ledger, once: each `needs_validation`
 * lead becomes a pending governance proposal (a human decides; nothing
 * merges). Whether confirmed findings exist is returned so the caller can
 * take the one signed action that fits, an internal disclosure draft.
 */
export async function applyRun(run: RunSummary, prisma: Pick<PrismaClient, "governanceProposal">): Promise<{ fresh: boolean; confirmed: number; proposals: number }> {
  if (run.meta.run_status === "in_progress") return { fresh: false, confirmed: 0, proposals: 0 };
  const marker = path.join(run.dir, "athena-applied.json");
  // Created exclusively first: two requests at the same moment cannot both carry the run over.
  try {
    await writeFile(marker, JSON.stringify({ at: new Date().toISOString(), cut: false, proposals: 0, state: "applying" }), { encoding: "utf8", flag: "wx" });
  } catch {
    return { fresh: false, confirmed: run.confirmed.length, proposals: 0 };
  }
  let proposals = 0;
  for (const lead of run.leads.slice(0, 8)) {
    const title = `安全审计线索：${String(lead.title).slice(0, 80)}`;
    if (await prisma.governanceProposal.findFirst({ where: { title } })) continue;
    const blocker = Array.isArray(lead.blockers) ? String((lead.blockers as unknown[])[0] ?? "") : "";
    await prisma.governanceProposal.create({
      data: { kind: "audit-lead", title, detail: `${run.name} · ${lead.fingerprint} · 待验证，不是已确认的漏洞。${blocker.slice(0, 160)} 执行器清单仍是 15 个。`, status: "pending", merged: false },
    });
    proposals += 1;
  }
  await writeFile(marker, JSON.stringify({ at: new Date().toISOString(), cut: run.confirmed.length > 0, proposals } satisfies Applied), "utf8");
  return { fresh: true, confirmed: run.confirmed.length, proposals };
}

/** The newest run a coding agent left in the skill's default output place, `~/security-audit-skill/<repo>/run-<N>`. */
export async function findAgentRun(root = process.cwd()): Promise<string | null> {
  const base = path.join(os.homedir(), "security-audit-skill", path.basename(root));
  const names = (await readdir(base).catch(() => [] as string[])).filter((name) => /^run-\d+$/.test(name)).sort((a, b) => Number(b.slice(4)) - Number(a.slice(4)));
  for (const name of names) {
    const stat = await lstat(path.join(base, name)).catch(() => null);
    if (stat?.isDirectory()) return path.join(base, name);
  }
  return null;
}

export async function importAgentRun(source: string | null, root = process.cwd()) {
  const skill = await verifySkill(root);
  if (!skill.ok) return { ok: false as const, reason: skill.reason };
  const from = source ?? (await findAgentRun(root));
  if (!from) return { ok: false as const, reason: "no run found under ~/security-audit-skill/<repo>/" };
  return importRun(from, root);
}

const SEVERITY = ["critical", "high", "medium", "low", "informational"];

function severityOf(item: Finding): string {
  return String(((item.severity ?? {}) as { overall_severity?: unknown }).overall_severity ?? "?");
}

/**
 * The newest imported run, when a later in-app run has become the latest.
 * Its confirmed findings must stay visible: an in-app run cannot confirm
 * anything, so it never supersedes them.
 */
export async function latestImported(root = process.cwd(), home?: string): Promise<RunSummary | null> {
  const runs = await listRuns(root, home);
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = await loadRun(runs[i]);
    if (run?.meta.athena_import) return run;
  }
  return null;
}

/** What the latest run says, in the owner's language. Read from the run's files, not from memory. */
export function speakAuditStatus(run: RunSummary | null, current: AuditJob | null, earlierImport: RunSummary | null = null): string {
  if (!run) {
    return "还没有安全审计的记录。说「安全审计 侦察」，我会只读地盘点本仓库的入口和危险去处，生成覆盖台账；说「安全审计 搜寻」，再让本机模型按台账逐个单元找问题，每个候选发现由一次全新的请求独立验证。我只审计这台电脑上的本仓库，不执行它的代码，不联网。";
  }
  const counts = run.counts;
  const athena = (run.meta.athena ?? {}) as Record<string, unknown>;
  const imported = Boolean(run.meta.athena_import);
  const checked =
    run.validated === true
      ? "两份结构化文件都过了技能自带的校验器。"
      : run.validated === false
        ? "注意：结构化文件没有通过技能自带的校验器，这一轮的结论不能用。"
        : "运行结束时会用技能自带的校验器检查两份结构化文件。";
  const partial = run.meta.profile === "quick" || counts.deferred > 0 ? "这是部分覆盖，" : "";
  const running = current && !current.finished && current.dir === run.dir ? `本机模型 ${current.seat} 还在搜寻：${current.done}/${current.total} 个单元。` : "";
  const bySeverity = SEVERITY.map((level) => [level, run.confirmed.filter((item) => severityOf(item) === level).length] as const).filter(([, n]) => n > 0).map(([level, n]) => `${level} ${n}`).join("，");
  const lines = [
    `最近一次安全审计：${run.name}（${imported ? "由编程代理按技能在沙箱里跑出后导入" : `本机内跑，只读源码、不执行；模型席位 ${String(athena.seat ?? "无")}`}，档位 ${run.meta.profile}，${run.meta.run_status === "complete" ? "已完成" : run.meta.run_status === "in_progress" ? "进行中" : `未完成：${String(run.meta.incomplete_reason ?? "原因未记录")}`}）。`,
    running,
    `覆盖台账 ${run.units} 个单元：已覆盖 ${counts.covered}，有候选 ${counts.candidate}，受阻 ${counts.blocked}，推迟 ${counts.deferred}。推迟的单元没有被审过。`,
    `记录：已确认 ${run.confirmed.length} 条${bySeverity ? `（${bySeverity}）` : ""}，待验证线索 ${run.leads.length} 条，验证时驳回 ${run.rejected.length} 条。${imported ? "" : "本机内的审计不执行任何代码，所以不会给出「已确认」，只会给出待验证的线索。"}`,
    ...run.confirmed.slice(0, 4).map((item) => `· 已确认［${severityOf(item)}］${String(item.title).slice(0, 70)}`),
    ...run.leads.slice(0, 4).map((item) => `· 待验证 ${String(item.title).slice(0, 70)}`),
    ...run.blocked.slice(0, 3).map((item) => `· 受阻（没能确认控制成立）${item.unit.slice(0, 70)}：${item.note.slice(0, 150)}`),
    `${checked}报告在 ${path.relative(process.cwd(), path.join(run.dir, "REPORT.md")) || "REPORT.md"}。${partial}没有记录的地方不代表没有问题。`,
  ];
  if (earlierImport && earlierImport.dir !== run.dir) {
    lines.push(
      `更早导入的运行 ${earlierImport.name}（编程代理在沙箱里跑出）仍然有效：已确认 ${earlierImport.confirmed.length} 条，待验证 ${earlierImport.leads.length} 条。本机内的运行不会推翻它的结论。`,
      ...earlierImport.confirmed.slice(0, 4).map((item) => `· 已确认［${severityOf(item)}］${String(item.title).slice(0, 70)}`),
    );
  }
  return lines.filter(Boolean).join("\n");
}

export function speakAuditStarted(start: Extract<AuditStart, { ok: true }>): string {
  const inventory = start.inventory;
  const found = `读了 ${inventory.files} 个源文件：接口 ${inventory.routes.length} 个，server action ${inventory.actions.reduce((sum, item) => sum + item.names.length, 0)} 个，启动子进程 ${inventory.exec.length} 处，对外请求 ${inventory.fetches.length} 处，模型请求 ${inventory.modelCalls.length} 处，写文件 ${inventory.writes.length} 处，IPC 通道 ${new Set(inventory.ipc.map((item) => item.channel)).size} 个。`;
  const plan = `按「入口 × 信任边界 × 攻击类别」生成 ${start.units} 个覆盖单元，台账通过了技能的校验器（${start.name}）。`;
  if (start.hunting) {
    return `侦察完成。${found}${plan}本机模型 ${start.seat} 正在后台按优先级搜寻前 ${start.hunting} 个单元：只看我给它的源码片段，不执行任何东西；每个候选发现再由一次全新的请求独立验证。说「安全审计」看进度和结果。`;
  }
  return `侦察完成。${found}${plan}${start.seat ? "这一轮只做侦察和覆盖计划，单元都记为推迟。说「安全审计 搜寻」再让本机模型逐个单元找问题。" : "没有本机模型在岗，所以只做了侦察和覆盖计划，单元都记为推迟。装一个本机模型后说「安全审计 搜寻」。"}`;
}

export const AUDIT_SCOPE_NOTE = "我只审计这台电脑上的本仓库：只读源码，不执行，不联网。不对别人的网站、服务器或系统做审计或测试。";

export { latestRun, listRuns, loadRun } from "./run";
export type { RunSummary } from "./run";
