import { constants } from "fs";
import { lstat, mkdir, open, readdir, rm, writeFile } from "fs/promises";
import path from "path";
import { countByStatus, defer, type Unit } from "./ledger";
import type { Inventory } from "./recon";
import { SKILL_COMMIT, runValidator } from "./skill";

/**
 * Run directories, the shared files of a run, and the reports derived from
 * them (SKILL.md "Write isolation"; VALIDATION-AND-REPORTING.md phases 4 and 6).
 *
 * A run lives in `.cache/security-audit/<repo>/run-<N>/`, which git ignores.
 * Athena is the only writer of the shared files. The prose reports are derived
 * from the final records and never change a verdict.
 */
export type Verdict = "confirmed" | "needs_validation" | "rejected";

export type Finding = {
  verdict: Verdict;
  fingerprint: string;
  title: string;
  description: string;
  [field: string]: unknown;
};

export type RunMeta = {
  run_id: string;
  repo: string;
  target: string;
  source_ref: { commit: string | null; dirty: boolean | null };
  profile: string;
  scope_paths: string[];
  budget: number | null;
  execution_policy: string;
  selected_companions: string[];
  prior_runs: string[];
  shared_file_owners: Record<string, string>;
  run_status: "in_progress" | "complete" | "incomplete";
  incomplete_reason?: string;
  [field: string]: unknown;
};

const SHARED = ["run-metadata.json", "architecture.md", "coverage-ledger.json", "findings.json", "REPORT.md", "FINDINGS-DETAIL.md", "NEEDS-VALIDATION.md"];
const MAX_JSON = 5 * 1024 * 1024;

export function auditHome(root = process.cwd()) {
  return path.join(root, ".cache", "security-audit", path.basename(root));
}

/**
 * Read a file that may have been written by someone else: never through a
 * link, only a regular file, bounded. The lstat refuses a link where the
 * platform has no O_NOFOLLOW; where it has one, the open itself refuses a link
 * swapped in after the lstat, and fstat checks the file that was opened.
 */
export async function readRegular(file: string, maxBytes = MAX_JSON): Promise<Buffer | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    if ((await lstat(file)).isSymbolicLink()) return null;
    handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxBytes) return null;
    const data = await handle.readFile();
    return data.length > maxBytes ? null : data;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

export async function readJson<T>(file: string, maxBytes = MAX_JSON): Promise<T | null> {
  const data = await readRegular(file, maxBytes);
  if (!data) return null;
  try {
    return JSON.parse(data.toString("utf8")) as T;
  } catch {
    return null;
  }
}

/** `home` is where runs are kept; tests point it at a temporary folder. */
export async function listRuns(root = process.cwd(), home = auditHome(root)): Promise<string[]> {
  const names = await readdir(home).catch(() => [] as string[]);
  return names
    .filter((name) => /^run-\d+$/.test(name))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((name) => path.join(home, name));
}

/** The next free run-N. The last mkdir is exclusive, so two runs started at once never share a folder. */
async function nextRunDir(root: string, home = auditHome(root)): Promise<string> {
  await mkdir(home, { recursive: true });
  const runs = await listRuns(root, home);
  let next = runs.length ? Number(path.basename(runs[runs.length - 1]).slice(4)) + 1 : 1;
  for (let tries = 0; tries < 50; tries += 1, next += 1) {
    const dir = path.join(home, `run-${next}`);
    try {
      await mkdir(dir);
      return dir;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error("no free run folder");
}

export async function saveMeta(dir: string, meta: RunMeta) {
  await writeFile(path.join(dir, "run-metadata.json"), JSON.stringify(meta, null, 1), "utf8");
}

/** Write the ledger sorted by coverage_id and check it with the skill's validator. */
export async function saveLedger(dir: string, units: Unit[], root = process.cwd()): Promise<{ ok: boolean; text: string }> {
  units.sort((a, b) => (a.coverage_id < b.coverage_id ? -1 : a.coverage_id > b.coverage_id ? 1 : 0));
  const file = path.join(dir, "coverage-ledger.json");
  await writeFile(file, JSON.stringify(units, null, 1), "utf8");
  return runValidator("ledger", file, root);
}

/** Write the records sorted by fingerprint and check them with the skill's validator. */
export async function saveFindings(dir: string, findings: Finding[], root = process.cwd()): Promise<{ ok: boolean; text: string }> {
  findings.sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : a.fingerprint > b.fingerprint ? 1 : 0));
  const file = path.join(dir, "findings.json");
  await writeFile(file, JSON.stringify(findings, null, 1), "utf8");
  return runValidator("findings", file, root);
}

export async function createRun(input: {
  root: string;
  inventory: Inventory;
  units: Unit[];
  architecture: string;
  budget: number;
  athena: Record<string, unknown>;
  home?: string;
}): Promise<{ dir: string; meta: RunMeta; ledger: { ok: boolean; text: string } }> {
  const prior = await listRuns(input.root, input.home);
  const dir = await nextRunDir(input.root, input.home);
  const companions = [...new Set(input.units.flatMap((unit) => unit.selected_companion_blocks.map((ref) => ref.slice(0, ref.indexOf("#")))))].sort();
  const meta: RunMeta = {
    run_id: `${input.inventory.repo}-${path.basename(dir)}`,
    repo: input.inventory.repo,
    target: input.root,
    source_ref: input.inventory.sourceRef,
    profile: "quick",
    scope_paths: ["src", "electron", "scripts", "prisma", "package.json"],
    budget: input.budget,
    execution_policy: "sandboxed-source-and-local-only",
    selected_companions: companions,
    prior_runs: prior,
    shared_file_owners: Object.fromEntries(SHARED.map((name) => [name, "athena"])),
    run_status: "in_progress",
    athena: { skill_commit: SKILL_COMMIT, ...input.athena },
  };
  await saveMeta(dir, meta);
  await writeFile(path.join(dir, "architecture.md"), input.architecture, "utf8");
  const ledger = await saveLedger(dir, input.units, input.root);
  await writeFile(path.join(dir, "findings.json"), "[]", "utf8");
  return { dir, meta, ledger };
}

/**
 * The final coverage critic of the quick profile, done in code: every surface
 * reconnaissance found must appear in some unit's starting paths, and every
 * closed unit must carry the paths and checks that closed it.
 */
export function coverageGaps(inventory: Inventory | null, units: Unit[]): string[] {
  const gaps: string[] = [];
  if (inventory) {
    const covered = new Set(units.flatMap((unit) => unit.starting_paths));
    const surfaces = [...inventory.routes.map((route) => route.path), ...inventory.actions.map((item) => item.path), ...(inventory.middleware ? [inventory.middleware.path] : [])];
    for (const file of new Set(surfaces)) if (!covered.has(file)) gaps.push(`entry surface without a unit: ${file}`);
    if (inventory.truncated) gaps.push("reconnaissance stopped at its file or size limit; later files were not inventoried");
  }
  for (const unit of units) {
    if ((unit.status === "covered" || unit.status === "candidate" || unit.status === "blocked") && (!unit.reviewed_paths.length || !unit.local_checks.length)) {
      gaps.push(`unit closed without paths or checks: ${unit.surface} × ${unit.attack_class}`);
    }
  }
  return gaps;
}

const esc = (value: unknown) => String(value ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

type Located = { file?: unknown; line?: unknown; description?: unknown; kind?: unknown; scope?: unknown };

function locations(list: unknown): string {
  return (Array.isArray(list) ? (list as Located[]) : []).map((item) => `\`${esc(item.file)}:${esc(item.line)}\``).join(" → ");
}

/** REPORT.md, derived from the final records and the ledger (phase 6). */
export function renderReport(meta: RunMeta, units: Unit[], findings: Finding[], gaps: string[]): string {
  const counts = countByStatus(units);
  const confirmed = findings.filter((item) => item.verdict === "confirmed");
  const leads = findings.filter((item) => item.verdict === "needs_validation");
  const rejected = findings.filter((item) => item.verdict === "rejected");
  const athena = (meta.athena ?? {}) as Record<string, unknown>;
  const partial = meta.profile === "quick" || meta.run_status !== "complete" || counts.deferred > 0;
  const lines: string[] = [
    `# Security audit report — ${meta.repo} (${meta.run_id})`,
    "",
    "## 1. Run",
    "",
    `- Profile: \`${meta.profile}\`. ${partial ? "**This is a partial pass**, not a complete audit." : ""}`,
    `- Status: \`${meta.run_status}\`${meta.incomplete_reason ? ` (${meta.incomplete_reason})` : ""}.`,
    `- Scope: ${meta.scope_paths.map((item) => `\`${item}\``).join(", ")}. Source ref: \`${meta.source_ref.commit ?? "unknown"}\`${meta.source_ref.dirty == null ? " (worktree state not checked)" : meta.source_ref.dirty ? " (dirty worktree)" : " (clean)"}.`,
    `- Budget: ${meta.budget ?? "not set"} agent invocation(s)${athena.spent != null ? `; spent ${esc(athena.spent)}` : ""}.`,
    `- Execution: source review and bounded local checks only (\`${meta.execution_policy}\`).${athena.mode ? ` Mode: ${esc(athena.mode)}.` : ""}${athena.seat ? ` Model seat: \`${esc(athena.seat)}\`.` : ""}`,
    `- Prior runs read: ${meta.prior_runs.length ? meta.prior_runs.map((item) => `\`${path.basename(item)}\``).join(", ") : "none exist"}.`,
    `- Deferred units: ${counts.deferred}. Out of scope: ${counts.out_of_scope}.`,
    "",
    "## 2. Posture",
    "",
    confirmed.length
      ? `${confirmed.length} confirmed finding(s) and ${leads.length} lead(s) that need validation.`
      : `No confirmed finding. ${leads.length} lead(s) need validation; ${rejected.length} candidate(s) were rejected during validation. A run with no confirmed record does not show the target is free of defects: see the coverage limits below.`,
    "",
    "## 3. Confirmed findings",
    "",
  ];
  if (confirmed.length) {
    lines.push("| Severity | Title | Boundary | Observed result |", "|---|---|---|---|");
    for (const item of confirmed) {
      const severity = (item.severity ?? {}) as { overall_severity?: unknown };
      const execution = (item.execution ?? {}) as { observed_result?: unknown };
      lines.push(`| ${esc(severity.overall_severity)} | ${esc(item.title)} | ${esc(item.intended_behavior).slice(0, 160)} | ${esc(execution.observed_result).slice(0, 200)} |`);
    }
    lines.push("", "## 4. Confirmed findings in detail", "");
    for (const item of confirmed) {
      const execution = (item.execution ?? {}) as { attacker_perspective?: unknown; instructions?: unknown; observed_result?: unknown };
      const remediation = (item.remediation ?? {}) as { strategy?: unknown };
      const severity = (item.severity ?? {}) as { likelihood?: { score?: unknown; reason?: unknown }; impact?: { score?: unknown; reason?: unknown }; overall_severity?: unknown };
      lines.push(
        `### ${esc(item.title)} (\`${item.fingerprint}\`)`,
        "",
        `- Source: ${locations(item.trace)}`,
        `- Lower-trust principal: ${esc(execution.attacker_perspective)}`,
        `- Root cause: ${esc(item.root_cause)}`,
        `- Conditions: ${(Array.isArray(item.conditions) ? (item.conditions as Located[]) : []).map((entry) => esc(entry.description)).join("; ") || "none stated"}`,
        `- Bounded reproduction: ${(Array.isArray(execution.instructions) ? (execution.instructions as unknown[]) : []).map(esc).join(" ")}`,
        `- Observed result: ${esc(execution.observed_result)}`,
        `- Priority: ${esc(severity.overall_severity)} — likelihood ${esc(severity.likelihood?.score)} (${esc(severity.likelihood?.reason)}); impact ${esc(severity.impact?.score)} (${esc(severity.impact?.reason)})`,
        `- Smallest source fix: ${esc(remediation.strategy)}`,
        "",
      );
    }
  } else {
    lines.push("None.", "");
  }
  lines.push("## 5. NEEDS VALIDATION", "", "These are leads, not confirmed vulnerabilities, and carry no severity.", "");
  if (leads.length) {
    lines.push("| Title | Trace | Blocker | Local next step | Owner-observed check |", "|---|---|---|---|---|");
    for (const item of leads) {
      const plan = (item.validation_plan ?? {}) as { local?: unknown; deployment?: unknown };
      lines.push(`| ${esc(item.title)} | ${locations(item.trace)} | ${(Array.isArray(item.blockers) ? (item.blockers as unknown[]) : []).map(esc).join("; ")} | ${esc(plan.local) || "—"} | ${esc(plan.deployment) || "—"} |`);
    }
  } else {
    lines.push("None.");
  }
  const hardening = units.flatMap((unit) => ((unit as Unit & { parent_hardening?: string[]; athena_hardening?: string[] }).parent_hardening ?? (unit as Unit & { athena_hardening?: string[] }).athena_hardening ?? []));
  lines.push("", "## 6. Hardening notes", "", hardening.length ? hardening.map((note) => `- ${esc(note)}`).join("\n") : "None recorded.", "");
  lines.push(
    "## 7. Coverage",
    "",
    `Units: ${units.length}. Covered ${counts.covered}, candidate ${counts.candidate}, blocked ${counts.blocked}, deferred ${counts.deferred}, not applicable ${counts.not_applicable}, out of scope ${counts.out_of_scope}.`,
    "",
    `Final coverage critic: ${gaps.length ? `${gaps.length} gap(s) — ${gaps.map(esc).join("; ")}.` : "no gap found by the critic."} ${athena.critic ? esc(athena.critic) : ""}`,
    "",
    "The ledger (`coverage-ledger.json`) is the coverage claim. A deferred unit was not reviewed.",
    "",
  );
  return lines.join("\n");
}

export function renderNeedsValidation(findings: Finding[]): string {
  const leads = findings.filter((item) => item.verdict === "needs_validation");
  const lines = ["# Needs validation", "", "Prioritised leads without severity. None of these is a confirmed vulnerability, and none is a request to test a live system.", ""];
  if (!leads.length) lines.push("None.");
  for (const item of leads) {
    const plan = (item.validation_plan ?? {}) as { local?: unknown; deployment?: unknown };
    lines.push(
      `## ${esc(item.title)} (\`${item.fingerprint}\`)`,
      "",
      esc(item.description),
      "",
      `- Claimed root cause: ${esc(item.claimed_root_cause)}`,
      `- Trace: ${locations(item.trace)}`,
      ...(Array.isArray(item.evidence) ? (item.evidence as Located[]) : []).map((entry) => `- Evidence \`${esc(entry.file)}:${esc(entry.line)}\`: ${esc(entry.description)}`),
      ...(Array.isArray(item.blockers) ? (item.blockers as unknown[]) : []).map((entry) => `- Blocker: ${esc(entry)}`),
      plan.local ? `- Bounded local step: ${esc(plan.local)}` : "",
      plan.deployment ? `- Owner-observed check: ${esc(plan.deployment)}` : "",
      "",
    );
  }
  return lines.filter((line) => line !== "").join("\n\n").replace(/\n\n- /g, "\n- ") + "\n";
}

export function renderDetail(findings: Finding[]): string {
  const rank = ["medium", "high", "critical"];
  const items = findings.filter((item) => item.verdict === "confirmed" && rank.includes(String(((item.severity ?? {}) as { overall_severity?: unknown }).overall_severity)));
  const lines = ["# Findings in detail", "", "Confirmed findings of medium severity or higher, with the source path and the bounded local reproduction.", ""];
  if (!items.length) lines.push("None.");
  for (const item of items) {
    const execution = (item.execution ?? {}) as { attacker_perspective?: unknown; payloads?: unknown; instructions?: unknown; observed_result?: unknown };
    const remediation = (item.remediation ?? {}) as { strategy?: unknown };
    lines.push(`## ${esc(item.title)} (\`${item.fingerprint}\`)`, "", esc(item.description), "", "Trace:");
    for (const entry of Array.isArray(item.trace) ? (item.trace as Located[]) : []) lines.push(`- ${esc(entry.kind)} \`${esc(entry.file)}:${esc(entry.line)}\` (${esc(entry.scope)}): ${esc(entry.description)}`);
    lines.push("", "Evidence:");
    for (const entry of Array.isArray(item.evidence) ? (item.evidence as Located[]) : []) lines.push(`- \`${esc(entry.file)}:${esc(entry.line)}\`: ${esc(entry.description)}`);
    lines.push(
      "",
      `Principal: ${esc(execution.attacker_perspective)}`,
      "",
      "Input:",
      ...(Array.isArray(execution.payloads) ? (execution.payloads as unknown[]) : []).map((entry) => `- \`${esc(entry)}\``),
      "",
      "Steps:",
      ...(Array.isArray(execution.instructions) ? (execution.instructions as unknown[]) : []).map((entry) => `- ${esc(entry)}`),
      "",
      `Observed: ${esc(execution.observed_result)}`,
      "",
      `Invariant: ${esc(item.intended_behavior)}`,
      "",
      `Fix: ${esc(remediation.strategy)}`,
      "",
    );
  }
  return lines.join("\n");
}

/** Close a run: defer what was never reached, validate both shared files, write the reports, set the status. */
export async function finalizeRun(input: {
  root: string;
  dir: string;
  meta: RunMeta;
  units: Unit[];
  findings: Finding[];
  inventory: Inventory | null;
  deferReason: string;
  incompleteReason?: string;
}): Promise<{ ledgerOk: boolean; findingsOk: boolean; gaps: string[] }> {
  for (const unit of input.units) if (unit.status === "planned" || unit.status === "in_progress") defer(unit, input.deferReason);
  const gaps = coverageGaps(input.inventory, input.units);
  const ledger = await saveLedger(input.dir, input.units, input.root);
  const findings = await saveFindings(input.dir, input.findings, input.root);
  const failed = !ledger.ok ? "coverage ledger failed validation" : !findings.ok ? "findings failed validation" : input.incompleteReason;
  input.meta.run_status = failed ? "incomplete" : "complete";
  if (failed) input.meta.incomplete_reason = failed;
  else delete input.meta.incomplete_reason;
  input.meta.athena = { ...((input.meta.athena ?? {}) as Record<string, unknown>), critic: "The critic of this run is deterministic code: it compares the inventory with the ledger.", validated: ledger.ok && findings.ok, validators: { ledger: ledger.text.slice(0, 200), findings: findings.text.slice(0, 200) } };
  await saveMeta(input.dir, input.meta);
  await writeFile(path.join(input.dir, "REPORT.md"), renderReport(input.meta, input.units, input.findings, gaps), "utf8");
  await writeFile(path.join(input.dir, "NEEDS-VALIDATION.md"), renderNeedsValidation(input.findings), "utf8");
  await writeFile(path.join(input.dir, "FINDINGS-DETAIL.md"), renderDetail(input.findings), "utf8");
  return { ledgerOk: ledger.ok, findingsOk: findings.ok, gaps };
}

export type RunSummary = {
  dir: string;
  name: string;
  meta: RunMeta;
  counts: ReturnType<typeof countByStatus>;
  units: number;
  confirmed: Finding[];
  leads: Finding[];
  rejected: Finding[];
  /** Units a reviewer could not settle, with the first reason: the useful part of a blocked unit. */
  blocked: { unit: string; note: string }[];
  /** Whether both shared files passed the skill's validators when the run closed; null while it runs. */
  validated: boolean | null;
};

export async function loadRun(dir: string): Promise<RunSummary | null> {
  const meta = await readJson<RunMeta>(path.join(dir, "run-metadata.json"), 512 * 1024);
  const units = await readJson<Unit[]>(path.join(dir, "coverage-ledger.json"));
  const findings = (await readJson<Finding[]>(path.join(dir, "findings.json"))) ?? [];
  if (!meta || !Array.isArray(units) || !Array.isArray(findings)) return null;
  return {
    dir,
    name: path.basename(dir),
    meta,
    counts: countByStatus(units),
    units: units.length,
    confirmed: findings.filter((item) => item.verdict === "confirmed"),
    leads: findings.filter((item) => item.verdict === "needs_validation"),
    rejected: findings.filter((item) => item.verdict === "rejected"),
    blocked: units.filter((unit) => unit.status === "blocked").map((unit) => ({ unit: `${unit.surface} × ${unit.attack_class}`, note: String(unit.unresolved[0] ?? "") })),
    validated: meta.run_status === "in_progress" ? null : meta.athena_import ? true : ((meta.athena ?? {}) as Record<string, unknown>).validated === true,
  };
}

export async function latestRun(root = process.cwd(), home = auditHome(root)): Promise<RunSummary | null> {
  const runs = await listRuns(root, home);
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = await loadRun(runs[i]);
    if (run) return run;
  }
  return null;
}

class Refused extends Error {}

/**
 * Bring in a run produced outside Athena, for example by a coding agent that
 * followed the skill with a sandbox. Everything in it is untrusted until both
 * validators pass. Only the shared files are read, each a bounded regular file
 * opened without following links; the validators then check Athena's own
 * copies, so what was checked is exactly what is kept. Nothing in the run is
 * executed.
 */
export async function importRun(source: string, root = process.cwd(), home = auditHome(root)): Promise<{ ok: true; run: RunSummary } | { ok: false; reason: string }> {
  const from = path.resolve(source);
  const stat = await lstat(from).catch(() => null);
  if (!stat?.isDirectory()) return { ok: false, reason: "that path is not a directory" };
  const copies = new Map<string, Buffer>();
  for (const name of SHARED) {
    const data = await readRegular(path.join(from, name));
    if (data) copies.set(name, data);
  }
  for (const name of ["run-metadata.json", "coverage-ledger.json", "findings.json"]) {
    if (!copies.has(name)) return { ok: false, reason: `${name} is missing, not a regular file, or too large` };
  }
  let meta: RunMeta | null = null;
  try {
    meta = JSON.parse((copies.get("run-metadata.json") as Buffer).toString("utf8")) as RunMeta;
  } catch {
    meta = null;
  }
  if (!meta || typeof meta !== "object" || typeof meta.run_id !== "string" || typeof meta.profile !== "string") return { ok: false, reason: "run-metadata.json is not a run description" };
  const dir = await nextRunDir(root, home);
  try {
    for (const [name, data] of copies) await writeFile(path.join(dir, name), data);
    const ledger = await runValidator("ledger", path.join(dir, "coverage-ledger.json"), root);
    if (!ledger.ok) throw new Refused(`coverage ledger failed validation: ${ledger.text.slice(0, 200)}`);
    const findings = await runValidator("findings", path.join(dir, "findings.json"), root);
    if (!findings.ok) throw new Refused(`findings failed validation: ${findings.text.slice(0, 200)}`);
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    return { ok: false, reason: error instanceof Refused ? error.message : `the run could not be copied: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}` };
  }
  const kept: RunMeta = {
    ...meta,
    prior_runs: Array.isArray(meta.prior_runs) ? meta.prior_runs : [],
    scope_paths: Array.isArray(meta.scope_paths) ? meta.scope_paths : [],
    source_ref: meta.source_ref && typeof meta.source_ref === "object" ? meta.source_ref : { commit: null, dirty: null },
    athena_import: { imported_at: new Date().toISOString(), from, validators: "both passed on Athena's copies", skill_commit: SKILL_COMMIT },
  };
  await saveMeta(dir, kept);
  const run = await loadRun(dir);
  return run ? { ok: true, run } : { ok: false, reason: "the imported run could not be read back" };
}
