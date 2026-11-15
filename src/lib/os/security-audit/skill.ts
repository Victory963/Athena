import { execFile } from "child_process";
import { createHash } from "crypto";
import { readFile } from "fs/promises";
import path from "path";

/**
 * Access to the vendored Cloudflare security-audit-skill (MIT, pinned commit,
 * unmodified; see vendor/security-audit-skill/VENDORED.md).
 *
 * Its text is copied into model prompts and its two validators are executed,
 * so every file Athena uses is checked against the recorded sha256 first. A
 * changed file stops the run. Athena never downloads the skill.
 */
export const SKILL_COMMIT = "c1c8a8c1471069fb0e188eeaff69b8e8db6564a8";

export function skillRoot(root = process.cwd()) {
  return path.join(root, "vendor", "security-audit-skill");
}

export function skillDir(root = process.cwd()) {
  return path.join(skillRoot(root), "skills", "security-audit");
}

type Manifest = { commit?: string; modified?: boolean; files?: Record<string, string> };

export type SkillCheck = { ok: true; commit: string; files: number } | { ok: false; reason: string };

let texts = new Map<string, string>();
const verified = new Map<string, SkillCheck>();

/**
 * Compare every vendored file with MANIFEST.json. A passing result is cached
 * per root; the texts used for prompts are replaced only after every file of
 * that root has passed, so a changed copy can never supply prompt text.
 */
export async function verifySkill(root = process.cwd()): Promise<SkillCheck> {
  const cached = verified.get(root);
  if (cached?.ok) return cached;
  try {
    const base = skillRoot(root);
    const manifest = JSON.parse(await readFile(path.join(base, "MANIFEST.json"), "utf8")) as Manifest;
    if (manifest.commit !== SKILL_COMMIT) return { ok: false, reason: "vendored skill is not the pinned commit" };
    const files = Object.entries(manifest.files ?? {});
    if (files.length < 20) return { ok: false, reason: "vendored skill manifest is incomplete" };
    const loaded = new Map<string, string>();
    for (const [name, expected] of files) {
      if (name.includes("..") || path.isAbsolute(name)) return { ok: false, reason: "manifest names an unsafe path" };
      const data = await readFile(path.join(base, name));
      if (createHash("sha256").update(data).digest("hex") !== expected) return { ok: false, reason: `vendored skill file changed: ${name}` };
      if (name.startsWith("skills/security-audit/")) loaded.set(name.slice("skills/security-audit/".length), data.toString("utf8"));
    }
    texts = loaded;
    const result: SkillCheck = { ok: true, commit: SKILL_COMMIT, files: files.length };
    verified.set(root, result);
    return result;
  } catch (error) {
    return { ok: false, reason: `vendored skill unreadable: ${error instanceof Error ? error.message : "unknown error"}` };
  }
}

function skillText(file: string): string {
  const text = texts.get(file);
  if (text == null) throw new Error(`skill file not loaded: ${file} (call verifySkill first)`);
  return text;
}

/**
 * The exact text of one block. A reference is `FILE.md#` plus the class name as
 * written in bold, or a section heading without its parenthetical qualifier
 * (RECONNAISSANCE.md, "Deterministic coverage ledger"). Null when it does not exist.
 */
export function blockText(ref: string): string | null {
  const at = ref.indexOf("#");
  if (at <= 0) return null;
  const file = ref.slice(0, at);
  const block = ref.slice(at + 1);
  if (!texts.has(file)) return null;
  const lines = skillText(file).split("\n");
  if (file === "ATTACK-CLASSES.md") {
    const starts = lines.map((line, index) => (/^\*\*[^*]+\*\* \(subagent_type/.test(line) ? index : -1)).filter((index) => index >= 0);
    for (let i = 0; i < starts.length; i += 1) {
      if (lines[starts[i]].startsWith(`**${block}** (subagent_type`)) {
        return lines.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : lines.length).join("\n").trimEnd();
      }
    }
    return null;
  }
  const nextSection = (from: number, alsoClass: boolean) => {
    for (let j = from; j < lines.length; j += 1) {
      if (lines[j].startsWith("## ") || (alsoClass && /^\*\*[^*]+\*\*\s*$/.test(lines[j]))) return j;
    }
    return lines.length;
  };
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startsWith("## ") && lines[i].slice(3).replace(/\s*\(.*\)\s*$/, "") === block) {
      return lines.slice(i, nextSection(i + 1, false)).join("\n").trimEnd();
    }
  }
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === `**${block}**`) return lines.slice(i, nextSection(i + 1, true)).join("\n").trimEnd();
  }
  return null;
}

/** The first fenced block after a heading, verbatim (the hunting method, the candidate gate, the verifier prompt). */
export function fencedAfter(file: string, heading: string): string {
  const text = skillText(file);
  const start = text.indexOf(heading);
  if (start < 0) throw new Error(`heading not found in ${file}: ${heading}`);
  const open = text.indexOf("```", start);
  const bodyStart = text.indexOf("\n", open) + 1;
  const close = text.indexOf("\n```", bodyStart);
  return text.slice(bodyStart, close);
}

/** Text of a skill file between two headings (the structured hunter result contract). */
export function between(file: string, from: string, to: string): string {
  const text = skillText(file);
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error(`section not found in ${file}`);
  return text.slice(start, end).trimEnd();
}

/** One verdict branch of report-schema.json, as JSON text. */
export function schemaBranch(verdict: "confirmed" | "needs_validation" | "rejected"): string {
  const schema = JSON.parse(skillText("report-schema.json")) as { items: { oneOf: { properties: { verdict: { const: string } } }[] } };
  const branch = schema.items.oneOf.find((item) => item.properties.verdict.const === verdict);
  if (!branch) throw new Error(`schema branch missing: ${verdict}`);
  return JSON.stringify(branch, null, 1);
}

/**
 * Run one of the skill's validators on a file: `node validate-….cjs <file>`.
 * They only read the file they are given. `process.execPath` is this Node
 * binary, not a name looked up on PATH.
 */
export function runValidator(kind: "findings" | "ledger", file: string, root = process.cwd()): Promise<{ ok: boolean; text: string }> {
  const script = path.join(skillDir(root), kind === "findings" ? "validate-findings.cjs" : "validate-coverage-ledger.cjs");
  return new Promise((resolve) => {
    // An empty environment: the validators need nothing from it.
    execFile(process.execPath, [script, file], { timeout: 30_000, windowsHide: true, maxBuffer: 400_000, env: {} as NodeJS.ProcessEnv }, (error, stdout, stderr) => {
      resolve({ ok: !error, text: `${stdout ?? ""}${stderr ?? ""}`.trim().slice(0, 4000) });
    });
  });
}
