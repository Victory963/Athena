import { lstat, readFile } from "fs/promises";
import path from "path";
import type { Check, Unit } from "./ledger";
import type { Fact } from "./recon";
import type { Finding } from "./run";
import { between, blockText, fencedAfter, schemaBranch } from "./skill";

/**
 * Phases 2, 3 and 5 of the audit as far as a model seat on this machine can do
 * them: coverage-led hunting of one unit, then an independent check of every
 * candidate by a fresh request (VALIDATION-AND-REPORTING.md; the quick profile
 * merges candidate validation and final record verification).
 *
 * What is different from a full run by a coding agent, and why:
 *  - The seat cannot open files, so Athena shows it numbered excerpts of the
 *    unit's starting paths and accepts only files and lines it was shown.
 *  - Nothing is executed: there is no sandbox inside Athena. The skill allows
 *    `confirmed` only with a bounded local observed result, so the in-app
 *    audit can end in `needs_validation` or `rejected`, never `confirmed`.
 *  - Every evidence entry must quote the line it cites. A quote that is not in
 *    the source discards the candidate, the same rule Athena applies to a
 *    model's reading of the owner's telemetry.
 *  - The owner's source is sent to a seat on this machine only.
 */
const OLLAMA_NATIVE = "http://127.0.0.1:11434/api/chat";
const NUM_CTX = 16384;
const EXCERPT_CHARS = 14_000;
/**
 * A prompt longer than the context window loses its beginning, which holds the
 * method. Measured prompts run near 3.8 characters per token; 2.6 is a
 * conservative bound, so the excerpt shrinks before a prompt can pass this.
 */
const PROMPT_CHARS_MAX = Math.floor((NUM_CTX - 1400 - 500) * 2.6);
const IN_APP_BLOCKER = "Athena's in-app audit cannot execute target code: no bounded local observed result exists for this path.";
const FINGERPRINT = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/;

export function agentId(role: "hunt" | "verify", model: string, n: number): string {
  const slug = model.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${role}-${n}-${slug}`.slice(0, 64).replace(/-+$/, "");
}

/** One request to a model on this machine, asking for a JSON object. Null when it does not answer. */
export async function askLocalJson(model: string, system: string, user: string, maxTokens: number, timeoutMs = 240_000): Promise<string | null> {
  try {
    const response = await fetch(OLLAMA_NATIVE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        options: { temperature: 0, num_ctx: NUM_CTX, num_predict: maxTokens },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const json = (await response.json()) as { message?: { content?: string } };
    return json.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

export type Shown = Map<string, Map<number, string>>;
export type Excerpt = { text: string; shown: Shown; truncated: boolean };

function windows(total: number, marks: number[], radius: number): [number, number][] {
  const spans = marks.map((line) => [Math.max(1, line - radius), Math.min(total, line + radius)] as [number, number]).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1] + 3) last[1] = Math.max(last[1], span[1]);
    else merged.push([...span]);
  }
  return merged;
}

/**
 * Numbered source excerpts for a prompt. Small files are shown whole; large
 * ones as windows around the lines reconnaissance or a candidate pointed at.
 */
export async function excerptsFor(root: string, files: string[], marks: Fact[] | { path: string; line: number }[], radius = 18, budget = EXCERPT_CHARS): Promise<Excerpt> {
  const shown: Shown = new Map();
  const parts: string[] = [];
  let used = 0;
  let truncated = false;
  for (const file of [...new Set(files)]) {
    if (file.includes("..") || path.isAbsolute(file)) continue;
    const full = path.join(root, file);
    const stat = await lstat(full).catch(() => null);
    if (!stat?.isFile() || stat.size > 400 * 1024) continue;
    const lines = (await readFile(full, "utf8")).split(/\r?\n/);
    const here = marks.filter((mark) => mark.path === file).map((mark) => mark.line);
    const spans: [number, number][] = lines.length <= 150 ? [[1, lines.length]] : here.length ? windows(lines.length, [6, ...here], radius) : [[1, Math.min(lines.length, 110)]];
    const fileLines = shown.get(file) ?? new Map<number, string>();
    for (const [from, to] of spans) {
      const body: string[] = [];
      for (let n = from; n <= to; n += 1) {
        const text = lines[n - 1].slice(0, 220);
        body.push(`${n}| ${text}`);
        fileLines.set(n, lines[n - 1]);
      }
      const block = `--- ${file} (lines ${from}-${to} of ${lines.length})\n${body.join("\n")}`;
      if (used + block.length > budget && parts.length) {
        truncated = true;
        for (let n = from; n <= to; n += 1) fileLines.delete(n);
        break;
      }
      used += block.length;
      parts.push(block);
    }
    if (fileLines.size) shown.set(file, fileLines);
    if (truncated) break;
  }
  return { text: parts.join("\n\n"), shown, truncated };
}

const squash = (value: string) => value.replace(/\s+/g, "");
/**
 * Model text cut to a bound for the ledger and the records. It cuts whole
 * characters (never half of a surrogate pair) and trims again after the cut:
 * the skill's validators reject text with outer whitespace or broken Unicode.
 */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
export const clip = (value: string, max: number) => Array.from(value.replace(LONE_SURROGATE, "").trim()).slice(0, max).join("").trim();
const str = (value: unknown, max = 900) => (typeof value === "string" ? clip(value, max) : "");

/** The cited line was shown to the seat, and the quote really is in it (or a neighbour). */
export function quoteHolds(shown: Shown, file: unknown, line: unknown, quote: unknown): boolean {
  if (typeof file !== "string" || !Number.isInteger(line)) return false;
  const lines = shown.get(file);
  if (!lines || !lines.has(line as number)) return false;
  const wanted = squash(str(quote, 400));
  if (wanted.length < 10) return false;
  const near = [-2, -1, 0, 1, 2].map((offset) => lines.get((line as number) + offset) ?? "").join("\n");
  return squash(near).includes(wanted);
}

function shownAt(shown: Shown, file: unknown, line: unknown): boolean {
  return typeof file === "string" && Number.isInteger(line) && Boolean(shown.get(file)?.has(line as number));
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

type Raw = Record<string, unknown>;

/**
 * Turn a seat's candidate into a `needs_validation` or `rejected` record, or
 * null. Only locations that were shown and quotes that are in the source
 * survive; the `quote` fields are checked here and are not part of the record.
 */
export function groundRecord(raw: unknown, unit: Unit, shown: Shown, verdict: "needs_validation" | "rejected", fingerprint?: string): Finding | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Raw;
  const title = str(item.title, 200);
  const description = str(item.description);
  const cause = str(item.claimed_root_cause) || str(item.root_cause);
  if (!title || !description || !cause) return null;
  const trace = (Array.isArray(item.trace) ? (item.trace as Raw[]) : [])
    .filter((entry) => entry && shownAt(shown, entry.file, entry.line) && str(entry.scope, 200) && str(entry.description))
    .map((entry) => ({ kind: "propagation", file: entry.file as string, line: entry.line as number, scope: str(entry.scope, 200), description: str(entry.description) }));
  const evidence = (Array.isArray(item.evidence) ? (item.evidence as Raw[]) : [])
    .filter((entry) => entry && str(entry.description) && quoteHolds(shown, entry.file, entry.line, entry.quote))
    .map((entry) => ({ file: entry.file as string, line: entry.line as number, description: str(entry.description) }));
  if (!trace.length || !evidence.length) return null;
  // A trace with several entries begins at the entrypoint and ends at the sink.
  if (trace.length === 1) trace[0].kind = (Array.isArray(item.trace) && (item.trace as Raw[])[0]?.kind === "sink") ? "sink" : "entrypoint";
  else {
    trace[0].kind = "entrypoint";
    trace[trace.length - 1].kind = "sink";
  }
  const given = str(item.fingerprint, 100);
  const print = fingerprint ?? (FINGERPRINT.test(given) && !/\d{2,}$|wave|agent|confirmed|needs_validation|rejected|critical|high|medium|low/i.test(given) ? given : `athena:${slug(unit.attack_class)}:${trace[trace.length - 1].file}`);
  const base = { fingerprint: print, title, description, claimed_root_cause: cause, trace, evidence };
  if (verdict === "rejected") {
    const reason = str(item.reason);
    return reason ? { verdict, ...base, reason } : null;
  }
  const blockers = (Array.isArray(item.blockers) ? (item.blockers as unknown[]) : []).map((entry) => str(entry, 400)).filter(Boolean).slice(0, 6);
  if (!blockers.some((entry) => /execut|sandbox|local/i.test(entry))) blockers.push(IN_APP_BLOCKER);
  const plan = (item.validation_plan && typeof item.validation_plan === "object" ? item.validation_plan : {}) as Raw;
  const local = str(plan.local, 600);
  const deployment = str(plan.deployment, 600);
  const validation_plan: Record<string, string> = {};
  if (local) validation_plan.local = local;
  if (deployment) validation_plan.deployment = deployment;
  if (!local && !deployment) validation_plan.local = "Reproduce the smallest effect of this path with dummy data inside an OS-enforced sandbox, as the skill requires, before treating it as confirmed.";
  return { verdict, ...base, blockers, validation_plan };
}

function parseObject(raw: string | null): Raw | null {
  if (!raw) return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(raw.slice(start, end + 1)) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
  } catch {
    return null;
  }
}

export type HunterOutcome = {
  disposition: "covered" | "candidate" | "blocked";
  checks: Check[];
  unresolved: string[];
  candidates: Finding[];
  hardening: string[];
};

/** Validate one seat's structured hunter result for one unit. Null when nothing usable came back. */
export function readHunterResult(raw: string | null, unit: Unit, shown: Shown, owner: string): HunterOutcome | null {
  const result = parseObject(raw);
  const units = Array.isArray(result?.units) ? (result?.units as Raw[]) : [];
  // One unit was assigned, so one entry maps to it even if the long ID was miscopied.
  const entry = units.find((item) => item?.coverage_id === unit.coverage_id) ?? (units.length === 1 ? units[0] : null);
  if (!result || !entry) return null;
  const checks: Check[] = (Array.isArray(entry.checks) ? (entry.checks as Raw[]) : [])
    .map((check) => ({
      agent_id: owner,
      reviewed_paths: (Array.isArray(check?.reviewed_paths) ? (check.reviewed_paths as unknown[]) : []).filter((file): file is string => typeof file === "string" && shown.has(file)),
      invariant: str(check?.invariant, 500),
      method: "source" as const,
      result: str(check?.result, 800),
      artifact: null,
    }))
    .filter((check) => check.reviewed_paths.length && check.invariant && check.result)
    .slice(0, 8);
  if (!checks.length) return null;
  const proposed = Array.isArray(result.candidates) ? (result.candidates as unknown[]) : [];
  const candidates = proposed.map((item) => groundRecord(item, unit, shown, "needs_validation")).filter((item): item is Finding => item !== null).slice(0, 2);
  const unresolved = (Array.isArray(entry.unresolved) ? (entry.unresolved as unknown[]) : []).map((item) => str(item, 400)).filter(Boolean).slice(0, 6);
  const hardening = (Array.isArray(result.hardening) ? (result.hardening as unknown[]) : []).map((item) => str(item, 300)).filter(Boolean).slice(0, 6);
  if (candidates.length) return { disposition: "candidate", checks, unresolved, candidates, hardening };
  if (proposed.length) {
    return { disposition: "blocked", checks, unresolved: [...unresolved, "The seat proposed a candidate whose locations or quotes could not be matched to the source shown; the invariant is not settled."], candidates: [], hardening };
  }
  if (entry.disposition === "blocked" || unresolved.length) {
    return { disposition: "blocked", checks, unresolved: unresolved.length ? unresolved : ["The seat could not settle the invariant from the source shown."], candidates: [], hardening };
  }
  return { disposition: "covered", checks, unresolved: [], candidates: [], hardening };
}

const IN_APP_LIMITS = (owner: string) =>
  [
    "## Limits of this in-app run (they take precedence where they differ from the method above)",
    "- You cannot open files or run anything. The numbered excerpt at the end is the only source you can see. Cite only files and lines shown there.",
    "- No sandbox exists in this run, so no target code can be executed. A candidate can therefore only be proposed with proposed_verdict \"needs_validation\" and a blocker naming the missing local check or deployment fact. Never use \"confirmed\".",
    "- In every evidence entry add a field \"quote\": the text of the cited line (at least 12 characters of it), copied exactly from the excerpt. A candidate whose quotes are not in the cited lines is discarded.",
    `- In every check use method \"source\", artifact null and agent_id \"${owner}\".`,
    "- If the excerpt does not show enough to settle the invariant, return disposition \"blocked\" and say what is missing in \"unresolved\". If the control holds, return \"covered\" with the check that shows it. Return an empty \"candidates\" array when nothing survives the candidate gate.",
  ].join("\n");

/** The hunter prompt, with the parts HUNTING.md requires, in its order. */
export function hunterPrompt(unit: Unit, architecture: string, excerpt: Excerpt, owner: string): { system: string; user: string } {
  const blocks = [...(unit.ordinary_attack_class_block ? [unit.ordinary_attack_class_block] : []), ...unit.selected_companion_blocks];
  const assigned = {
    coverage_id: unit.coverage_id,
    surface: unit.surface,
    boundary: unit.boundary,
    subsystem: unit.subsystem,
    attack_class: unit.attack_class,
    canonical_refs: unit.canonical_refs,
    starting_paths: unit.starting_paths,
    ordinary_attack_class_block: unit.ordinary_attack_class_block,
    selected_companion_blocks: unit.selected_companion_blocks,
  };
  const user = [
    "## Architecture summary",
    architecture,
    "## Assigned coverage unit",
    "```json\n" + JSON.stringify(assigned, null, 1) + "\n```",
    "## Selected blocks (verbatim from the skill)",
    ...blocks.map((ref) => `### ${ref}\n\n${blockText(ref) ?? ""}`),
    "## Excluded blocks",
    unit.excluded_blocks.length ? unit.excluded_blocks.map((item) => `- ${item.block}: ${item.reason}`).join("\n") : "None for this unit.",
    "## Core hunting method (verbatim)",
    "```text\n" + fencedAfter("HUNTING.md", "#### Core hunting method") + "\n```",
    "## Core validation rules (verbatim)",
    "```text\n" + fencedAfter("HUNTING.md", "#### Core validation rules") + "\n```",
    "## Exclusions",
    "No carried prior confirmed record and no peer-owned unit: you own exactly the one unit above.",
    between("HUNTING.md", "## Structured hunter result", "## Parent consolidation and ledger update"),
    "### report-schema.json, needs_validation branch",
    "```json\n" + schemaBranch("needs_validation") + "\n```",
    IN_APP_LIMITS(owner),
    "## Source excerpt" + (excerpt.truncated ? " (cut at the excerpt budget; say so under \"unresolved\" if the missing part is decisive)" : ""),
    excerpt.text,
  ].join("\n\n");
  return {
    system: "You are a hunter in a defensive, source-first security audit. Your goal is to find source-grounded security invariant failures in your assigned coverage unit and the smallest fix for each. Return exactly one JSON object matching the structured-result contract in the prompt, with no surrounding prose.",
    user,
  };
}

/** The candidate-verifier prompt (VALIDATION-AND-REPORTING.md, phase 3), for a fresh request that never saw the hunter's conversation. */
export function verifierPrompt(candidate: Finding, architecture: string, excerpt: Excerpt): { system: string; user: string } {
  const user = [
    "```text\n" + fencedAfter("VALIDATION-AND-REPORTING.md", "#### Candidate-verifier prompt") + "\n```",
    "## Limits of this in-app run (they take precedence where they differ from the prompt above)",
    [
      "- You cannot open files or run anything. The numbered excerpt at the end is the only source you can see. Cite only files and lines shown there.",
      "- No sandbox exists, so nothing can be reproduced. Decide \"needs_validation\" or \"rejected\". Do not decide \"confirmed\".",
      "- Keep the candidate's fingerprint. In every evidence entry add a field \"quote\" with the text of the cited line (at least 12 characters), copied exactly.",
      "- Reject the candidate when the source shown refutes its trace, shows a control that prevents it, or shows no affected principal or resource. Give the reason in \"reason\".",
    ].join("\n"),
    "## Architecture facts",
    architecture.slice(0, 2600),
    "## Candidate (not written by you)",
    "```json\n" + JSON.stringify(candidate, null, 1) + "\n```",
    "### report-schema.json, needs_validation branch",
    "```json\n" + schemaBranch("needs_validation") + "\n```",
    "### report-schema.json, rejected branch",
    "```json\n" + schemaBranch("rejected") + "\n```",
    "## Source excerpt",
    excerpt.text,
  ].join("\n\n");
  return { system: "You are a fresh verifier in a defensive, source-first security audit. You did not write the candidate you are given. Try to refute it from the source shown. Return exactly one JSON object and no surrounding prose.", user };
}

/** Validate a verifier's decision. A malformed result is discarded, not repaired. */
export function readVerifierDecision(raw: string | null, candidate: Finding, unit: Unit, shown: Shown): Finding | null {
  const result = parseObject(raw);
  const decision = str(result?.decision, 40);
  if (!result || !["confirmed", "needs_validation", "rejected"].includes(decision)) return null;
  // The in-app audit executes nothing, so a "confirmed" decision can only stand as needs_validation.
  return groundRecord(result.record, unit, shown, decision === "rejected" ? "rejected" : "needs_validation", candidate.fingerprint);
}

/**
 * A local seat saying "the control holds" is not yet coverage: a 4B model
 * closed a unit as covered although the guard it cited only ran for another
 * route prefix. So every `covered` claim goes to a fresh request that tries to
 * refute it. It must name the enforcing line and quote it, and look for a
 * path the control does not reach.
 */
export function coverCheckPrompt(unit: Unit, checks: Check[], excerpt: Excerpt): { system: string; user: string } {
  const blocks = [...(unit.ordinary_attack_class_block ? [unit.ordinary_attack_class_block] : []), ...unit.selected_companion_blocks.filter((ref) => !/#(Core discipline|Universal moves|Validation rules)$/.test(ref))];
  const user = [
    "Another reviewer concluded that the security control below holds for this coverage unit. You did not write that conclusion. Try to refute it from the source shown.",
    "## Coverage unit",
    "```json\n" + JSON.stringify({ surface: unit.surface, boundary: unit.boundary, attack_class: unit.attack_class, canonical_refs: unit.canonical_refs }, null, 1) + "\n```",
    "## Attack class (verbatim from the skill)",
    ...blocks.map((ref) => `### ${ref}\n\n${blockText(ref) ?? ""}`),
    "## The other reviewer's checks",
    "```json\n" + JSON.stringify(checks.map((check) => ({ invariant: check.invariant, result: check.result, reviewed_paths: check.reviewed_paths })), null, 1) + "\n```",
    "## What to decide",
    [
      "Does the source shown establish the invariant for EVERY path that reaches the surface?",
      "1. Find the line that enforces the control. Copy it exactly into \"quote\" (at least 12 characters), with its \"file\" and \"line\".",
      "2. Then look for a path where that line does not run or does not apply: a condition around it, a different route prefix, a sibling handler, an early return, a fallback, a parallel entry to the same effect. Compare what the control checks with what the surface accepts. If you find such a path, describe it in \"gap\" and set \"holds\" to false.",
      "3. If the excerpt does not show an enforcing line at all, set \"holds\" to false and say what is missing in \"gap\".",
      "You cannot open files or run anything; cite only lines shown in the excerpt.",
      "Return exactly one JSON object: {\"holds\": true or false, \"file\": \"...\", \"line\": 0, \"quote\": \"...\", \"gap\": \"...\"}",
    ].join("\n"),
    "## Source excerpt",
    excerpt.text,
  ].join("\n\n");
  return { system: "You are a fresh reviewer in a defensive, source-first security audit. Your job is to refute a claim that a control holds, or to tie it to the exact source line that enforces it. Return exactly one JSON object and no surrounding prose.", user };
}

/** The claim stands only when the reviewer says so and the enforcing line it quotes is in the source. */
export function readCoverCheck(raw: string | null, shown: Shown): { holds: boolean; where: string; gap: string } {
  const result = parseObject(raw);
  if (!result || typeof result.holds !== "boolean") return { holds: false, where: "", gap: "The independent re-check returned no valid answer, so the claim that the control holds is not established." };
  const gap = str(result.gap, 500);
  if (!result.holds) return { holds: false, where: "", gap: gap || "The independent re-check did not find the control established for every path." };
  if (!quoteHolds(shown, result.file, result.line, result.quote)) {
    return { holds: false, where: "", gap: "The independent re-check named no enforcing line that is in the source shown, so the claim that the control holds is not established." };
  }
  return { holds: true, where: `${String(result.file)}:${String(result.line)}`, gap };
}

export type UnitRun = { outcome: HunterOutcome | null; records: Finding[]; unvalidated: string[]; calls: number; verifierChecks: Check[] };

/** Hunt one unit with a local seat, then give every surviving candidate to a fresh verifier request. */
export async function huntUnit(input: {
  root: string;
  unit: Unit;
  architecture: string;
  model: string;
  owner: string;
  verifier: (n: number) => string;
  ask?: typeof askLocalJson;
}): Promise<UnitRun> {
  const ask = input.ask ?? askLocalJson;
  let calls = 0;
  let excerpt = await excerptsFor(input.root, input.unit.starting_paths, input.unit.athena_facts);
  if (!excerpt.shown.size) return { outcome: null, records: [], unvalidated: [], calls, verifierChecks: [] };
  let prompt = hunterPrompt(input.unit, input.architecture, excerpt, input.owner);
  const over = prompt.system.length + prompt.user.length - PROMPT_CHARS_MAX;
  if (over > 0) {
    excerpt = await excerptsFor(input.root, input.unit.starting_paths, input.unit.athena_facts, 18, Math.max(3000, EXCERPT_CHARS - over));
    prompt = hunterPrompt(input.unit, input.architecture, excerpt, input.owner);
  }
  calls += 1;
  const outcome = readHunterResult(await ask(input.model, prompt.system, prompt.user, 1400), input.unit, excerpt.shown, input.owner);
  if (!outcome) return { outcome: null, records: [], unvalidated: [], calls, verifierChecks: [] };
  const records: Finding[] = [];
  const unvalidated: string[] = [];
  const verifierChecks: Check[] = [];
  let n = 0;
  if (outcome.disposition === "covered") {
    n += 1;
    calls += 1;
    const reviewer = input.verifier(n);
    const prompt2 = coverCheckPrompt(input.unit, outcome.checks, excerpt);
    const verdict = readCoverCheck(await ask(input.model, prompt2.system, prompt2.user, 500), excerpt.shown);
    if (verdict.holds) {
      verifierChecks.push({
        agent_id: reviewer,
        reviewed_paths: [verdict.where.slice(0, verdict.where.lastIndexOf(":"))],
        invariant: "Independent re-check, by a fresh request, of the claim that the control holds",
        method: "source",
        result: `The enforcing line is ${verdict.where}; the re-check found no path around it in the source shown.`,
        artifact: null,
      });
    } else {
      outcome.disposition = "blocked";
      outcome.unresolved = [verdict.gap];
    }
  }
  for (const candidate of outcome.candidates) {
    const cited = [...(candidate.trace as { file: string; line: number }[]), ...(candidate.evidence as { file: string; line: number }[])].map((entry) => ({ path: entry.file, line: entry.line }));
    const view = await excerptsFor(input.root, cited.map((entry) => entry.path), cited, 25, 12_000);
    const check = verifierPrompt(candidate, input.architecture, view);
    let decided: Finding | null = null;
    let who = "";
    // A malformed result is discarded; one more fresh verifier may try.
    for (let attempt = 0; attempt < 2 && !decided; attempt += 1) {
      n += 1;
      calls += 1;
      who = input.verifier(n);
      decided = readVerifierDecision(await ask(input.model, check.system, check.user, 1200), candidate, input.unit, view.shown);
    }
    if (!decided) {
      unvalidated.push(candidate.fingerprint);
      continue;
    }
    records.push(decided);
    verifierChecks.push({
      agent_id: who,
      reviewed_paths: [...new Set(cited.map((entry) => entry.path))],
      invariant: `Independent re-check of candidate ${candidate.fingerprint} by a fresh request`,
      method: "source",
      result: decided.verdict === "rejected" ? `Rejected: ${str(decided.reason, 300)}` : "Kept as needs_validation: the source supports the trace, and the decisive fact cannot be observed without execution.",
      artifact: null,
    });
  }
  return { outcome, records, unvalidated, calls, verifierChecks };
}
