import { execFile } from "child_process";
import { lstat, readFile, readdir } from "fs/promises";
import path from "path";
import type { Grade } from "./patch";

/**
 * Credential hygiene for the secrets Athena itself holds.
 *
 * The countermeasure named for the smartphone-app case is to manage the
 * privileges and the validity period of credentials strictly, because a
 * credential that ships inside an app can be taken out of it. Athena's
 * equivalents are the keys in `.env` and in the other settings files Next
 * loads (`.env.local` and the per-mode ones): they must stay on the server
 * side, must not be readable by other accounts, must not reach the page, and
 * should not live forever. This reading checks exactly those four things, and a fifth
 * that official guidance asks for at commit time: no key-shaped string sitting
 * in the source tree, where it would be committed and shipped.
 *
 * Only names are reported. Values are compared in memory to look for a leak
 * into the built page and are never logged, stored or returned.
 */
export const SECRET_NAME = /(KEY|TOKEN|SECRET|PASSWORD|PASSPHRASE)$/i;
export const ROTATE_DAYS = 90;
const BUNDLE_BYTES = 40 * 1024 * 1024;
const BUNDLE_FILES = 2000;
/** A settings file is a few lines. One of a megabyte or more is something else, and is not read. */
const ENV_FILE_BYTES = 1024 * 1024;
/** A value this long is looked for as it is. A shorter one could be part of an ordinary word, so it is looked for only between quotes. */
const COMPARE_PLAIN = 12;
/** Below this a value is not looked for at all: too short to tell from ordinary text. */
const COMPARE_MIN = 6;

export type CredentialReading = {
  envFile: boolean;
  /** The settings files that exist, by name. */
  files: string[];
  /** Names of secret-like settings that have a value. */
  secrets: string[];
  ageDays: number | null;
  /** Readable by other accounts on this machine. Null where file modes mean nothing (Windows, mounted Windows drives). */
  looseMode: boolean | null;
  /** Secret-like names with the prefix that makes Next put them into the page. */
  publicNames: string[];
  /** Secrets whose value was found in the built page. */
  bundleLeaks: string[];
  /** Key-shaped strings found in source files: where and what kind, never the string itself. */
  sourceHits: SourceHit[];
  ignoredByGit: boolean | null;
  grade: Grade;
  note: string;
};

export type SourceHit = { file: string; line: number; kind: string };

/**
 * Shapes of well-known credentials. Deliberately narrow: each one is a prefix
 * a provider documents plus its length, so ordinary identifiers do not match.
 */
const KEY_SHAPES: [string, RegExp][] = [
  ["私钥", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["GitHub 令牌", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/],
  ["Anthropic 密钥", /\bsk-ant-[A-Za-z0-9_-]{24,}/],
  ["OpenAI 式密钥", /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}/],
  ["Hugging Face 令牌", /\bhf_[A-Za-z0-9]{30,}\b/],
  ["AWS 访问密钥", /\bAKIA[0-9A-Z]{16}\b/],
  ["Google API 密钥", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Slack 令牌", /\bxox[baprs]-[A-Za-z0-9-]{20,}/],
];
const SCAN_DIRS = ["src", "scripts", "electron", "prisma", "docs"];
const SCAN_ROOT_FILES = ["README.md", "package.json", "next.config.ts", ".env.example"];
const SCAN_SKIP = new Set(["node_modules", ".next", ".cache", ".git", "vendor", "dist", "build", "migrations"]);
const SCAN_TESTS = /(^|\/)self-check[^/]*$|\.(test|spec)\.[a-z]+$/;
const SCAN_FILES = 3000;
const SCAN_FILE_BYTES = 400 * 1024;
const SCAN_HITS = 20;

/** One file's text → key-shaped strings by line. Exported so the shapes can be tested on sample text. */
export function scanText(file: string, text: string): SourceHit[] {
  const hits: SourceHit[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length && hits.length < SCAN_HITS; i += 1) {
    for (const [kind, shape] of KEY_SHAPES) {
      if (shape.test(lines[i])) {
        hits.push({ file, line: i + 1, kind });
        break;
      }
    }
  }
  return hits;
}

/** `left` counts what the scan did not read: text files over the size limit, and whatever lay beyond the file limit. */
async function sourceFiles(root: string, rel: string, out: string[], left: { count: number }) {
  for (const name of (await readdir(path.join(root, rel)).catch(() => [] as string[])).sort()) {
    if (SCAN_SKIP.has(name)) continue;
    const child = rel ? `${rel}/${name}` : name;
    const entry = await lstat(path.join(root, child)).catch(() => null);
    if (!entry || entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) await sourceFiles(root, child, out, left);
    else if (entry.isFile() && !SCAN_TESTS.test(child) && !/\.(png|jpg|jpeg|gif|ico|woff2?|zip|gz|db|pdf)$/i.test(name)) {
      if (entry.size > SCAN_FILE_BYTES || out.length >= SCAN_FILES) left.count += 1;
      else out.push(child);
    }
  }
}

/** Key-shaped strings in the source tree, and how many files were not read. `.env` is not scanned: that is where keys belong. */
export async function scanSource(root: string): Promise<{ hits: SourceHit[]; skipped: number }> {
  const files: string[] = [];
  const left = { count: 0 };
  for (const dir of SCAN_DIRS) await sourceFiles(root, dir, files, left);
  for (const name of SCAN_ROOT_FILES) if ((await lstat(path.join(root, name)).catch(() => null))?.isFile()) files.push(name);
  const hits: SourceHit[] = [];
  for (const file of files) {
    if (hits.length >= SCAN_HITS) break;
    const text = await readFile(path.join(root, file), "utf8").catch(() => null);
    if (text != null) hits.push(...scanText(file, text));
  }
  return { hits: hits.slice(0, SCAN_HITS), skipped: left.count };
}

export async function scanSourceSecrets(root: string): Promise<SourceHit[]> {
  return (await scanSource(root)).hits;
}

/**
 * The settings files Next loads, `.env` first for reading order here. Next itself prefers the more
 * specific one when a name is in several (`.env.<mode>.local`, `.env.local`, `.env.<mode>`, `.env`).
 * The test-mode files are left out: Athena does not run in that mode.
 */
export const ENV_FILES = [".env", ".env.local", ".env.development", ".env.development.local", ".env.production", ".env.production.local"] as const;

/**
 * One assignment, by the reading rules of dotenv 16, which is what Next uses to load these files:
 * an optional `export`; a name of letters, digits, `_`, `.` and `-`; `=` or `: `; then a value in
 * single, double or back quotes (it may run over several lines), or a bare value that ends at the
 * first `#`.
 */
const ENV_ENTRY = /\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?$/my;

/**
 * Settings text → name/value pairs, read the way Next reads it, so that `KEY= # fill in later` is
 * empty and not a value, and a name Next would load is not missed. One step is left out on purpose:
 * Next also replaces `$NAME` inside a value. The text here is what is written in the file.
 */
export function parseEnv(text: string): Record<string, string> {
  const found: Record<string, string> = {};
  const src = text.replace(/\r\n?/g, "\n");
  let at = 0;
  while (at < src.length) {
    const eol = src.indexOf("\n", at);
    const end = eol < 0 ? src.length : eol;
    // Blank lines and comment lines are stepped over here, one at a time. Left to the expression, a
    // long run of empty lines is read again from every line in it, and a large file takes minutes.
    let first = at;
    while (first < end && /\s/.test(src[first])) first += 1;
    if (first === end || src[first] === "#") {
      at = end + 1;
      continue;
    }
    ENV_ENTRY.lastIndex = at;
    const match = ENV_ENTRY.exec(src);
    if (!match) {
      at = end + 1;
      continue;
    }
    let value = (match[2] ?? "").trim();
    const quote = value[0];
    value = value.replace(/^(['"`])([\s\S]*)\1$/, "$2");
    if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    found[match[1]] = value;
    // A match ends at the end of a line; a quoted value may have taken several lines with it.
    at = ENV_ENTRY.lastIndex + 1;
  }
  return found;
}

/** A value that carries a login inside an address: "postgres://user:password@host/db". The setting is a secret whatever it is called. */
const HOLDS_LOGIN = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i;

export function secretNames(env: Record<string, string>): string[] {
  return Object.keys(env).filter((name) => (SECRET_NAME.test(name) && env[name].trim() !== "") || HOLDS_LOGIN.test(env[name].trim())).sort();
}

export function publicSecretNames(env: Record<string, string>): string[] {
  return Object.keys(env).filter((name) => /^NEXT_PUBLIC_/i.test(name) && SECRET_NAME.test(name)).sort();
}

/**
 * Whether .gitignore keeps a file in the project folder out of commits, read from the text alone.
 * Patterns for a name in this folder are read (`.env`, `.env*`, `.env.*.local`, `.env.[dl]*`, and
 * the same behind a leading double star and slash); the last one that fits decides, and a line that starts with `!` takes the file
 * back in. `.env` alone does not cover `.env.local`. As in git, blanks in front of a pattern are
 * part of it and blanks behind it are not. This is the fallback: where the folder is a git
 * repository, git itself is asked.
 */
export function gitIgnores(gitignore: string, name: string): boolean {
  let ignored = false;
  for (const raw of gitignore.split(/\r?\n/)) {
    const line = raw.replace(/(?<!\\)[ \t]+$/, "");
    if (!line || line.startsWith("#")) continue;
    const negated = line.startsWith("!");
    // A leading "/" or "**/" still names a file in this folder; any other slash names something deeper.
    const pattern = (negated ? line.slice(1) : line).replace(/^\/?(?:\*\*\/)*/, "");
    if (!pattern || pattern.includes("/")) continue;
    let shape = "";
    for (let i = 0; i < pattern.length; i += 1) {
      const ch = pattern[i];
      if (ch === "\\" && i + 1 < pattern.length) shape += pattern[(i += 1)].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      else if (ch === "*") shape += "[^/]*";
      else if (ch === "?") shape += "[^/]";
      else if (ch === "[") {
        const close = pattern.indexOf("]", i + 2);
        if (close < 0) shape += "\\[";
        else {
          const inner = pattern.slice(i + 1, close);
          shape += `[${inner.startsWith("!") ? `^${inner.slice(1)}` : inner}]`.replace(/\\(?!\])/g, "\\\\");
          i = close;
        }
      } else shape += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    let fits = false;
    try {
      fits = new RegExp(`^${shape}$`).test(name);
    } catch {
      fits = false;
    }
    if (fits) ignored = !negated;
  }
  return ignored;
}

/** What git itself says about some files of a folder: which it ignores, and which it already tracks. Null when git could not be asked. */
export type GitFacts = { repo: boolean; ignored: string[]; tracked: string[] } | null;

function git(root: string, args: string[]): Promise<{ code: number; out: string; err: string } | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-C", root, "-c", "core.fsmonitor=false", ...args],
      { timeout: 4000, windowsHide: true, maxBuffer: 200_000, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" } },
      (error, stdout, stderr) => {
        const code = error ? (typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === "number" ? ((error as unknown as { code: number }).code) : -1) : 0;
        resolve(code < 0 ? null : { code, out: String(stdout ?? ""), err: String(stderr ?? "") });
      },
    );
  });
}

/**
 * Ask git, read-only, about files in `root`: `check-ignore` for what is ignored and `ls-files` for
 * what is already tracked. A file committed before .gitignore listed it stays tracked, and git goes
 * on committing its changes whatever .gitignore says.
 */
export async function askGit(root: string, names: string[]): Promise<GitFacts> {
  const inside = await git(root, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside) return null;
  if (inside.code !== 0 || inside.out.trim() !== "true") return /not a git repository/i.test(inside.err) || inside.out.trim() === "false" ? { repo: false, ignored: [], tracked: [] } : null;
  if (!names.length) return { repo: true, ignored: [], tracked: [] };
  const [ignored, tracked] = await Promise.all([git(root, ["check-ignore", "--", ...names]), git(root, ["ls-files", "--", ...names])]);
  if (!ignored || !tracked || ignored.code > 1 || tracked.code !== 0) return null;
  const lines = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return { repo: true, ignored: lines(ignored.out), tracked: lines(tracked.out) };
}

export function gitIgnoresEnv(gitignore: string): boolean {
  return gitIgnores(gitignore, ".env");
}

async function bundleFiles(dir: string, out: string[]) {
  if (out.length >= BUNDLE_FILES) return;
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const full = path.join(dir, name);
    const entry = await lstat(full).catch(() => null);
    if (!entry || entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) await bundleFiles(full, out);
    else if (entry.isFile() && /\.(js|css|html|json|map)$/.test(name)) out.push(full);
    if (out.length >= BUNDLE_FILES) return;
  }
}

/**
 * Which of these name/value pairs appear, by value, in the files the browser downloads, and whether
 * every file was looked at. A long value is looked for as it is; a shorter one only between quotes,
 * where it stands as a value of its own; one shorter than that is not looked for (the caller says so).
 */
async function findLeaks(root: string, pairs: [string, string][]): Promise<{ leaked: string[]; complete: boolean }> {
  const wanted = pairs
    .filter(([, value]) => value.length >= COMPARE_MIN)
    .map(([name, value]) => ({ name, needles: value.length >= COMPARE_PLAIN ? [value] : [`"${value}"`, `'${value}'`, `\`${value}\``] }));
  if (!wanted.length) return { leaked: [], complete: true };
  const files: string[] = [];
  await bundleFiles(path.join(root, ".next", "static"), files);
  const names = new Set(wanted.map((item) => item.name));
  const leaked = new Set<string>();
  let budget = BUNDLE_BYTES;
  let read = 0;
  for (const file of files) {
    if (budget <= 0 || leaked.size === names.size) break;
    const data = await readFile(file).catch(() => null);
    read += 1;
    if (!data) continue;
    budget -= data.length;
    for (const item of wanted) if (!leaked.has(item.name) && item.needles.some((needle) => data.includes(needle))) leaked.add(item.name);
  }
  // Not complete: the file list was cut short, or the byte budget ran out before the last file.
  const complete = leaked.size === names.size || (files.length < BUNDLE_FILES && read === files.length);
  return { leaked: [...leaked].sort(), complete };
}

/** Which of these secrets appear, by value, in the files the browser downloads. */
export async function findBundleLeaks(root: string, env: Record<string, string>, names: string[]): Promise<string[]> {
  return (await findLeaks(root, names.map((name) => [name, env[name]]))).leaked;
}

export function gradeCredentials(reading: Omit<CredentialReading, "grade" | "note" | "files">): Grade {
  if (reading.bundleLeaks.length || reading.publicNames.length || reading.sourceHits.length) return "action";
  if (reading.secrets.length && (reading.looseMode === true || reading.ignoredByGit === false)) return "action";
  if (reading.secrets.length && reading.ageDays != null && reading.ageDays > ROTATE_DAYS) return "attention";
  return "ok";
}

type EnvFile = {
  name: string;
  /** A regular file that was read; a link (not followed); a file that could not be read (no permission, or far too large to be a settings file). */
  state: "read" | "link" | "unreadable";
  env: Record<string, string>;
  secrets: string[];
  ageDays: number;
  /** Readable by other accounts. Null where file modes mean nothing. */
  loose: boolean | null;
  /** Kept out of commits. Null when neither git nor a .gitignore could say. */
  ignored: boolean | null;
  /** Already tracked by git. Null when git could not be asked. */
  tracked: boolean | null;
};

async function readEnvFile(root: string, name: string, now: number): Promise<Omit<EnvFile, "ignored" | "tracked"> | null> {
  const file = path.join(root, name);
  const entry = await lstat(file).catch(() => null);
  if (!entry || (!entry.isFile() && !entry.isSymbolicLink())) return null;
  // Modes are meaningful on a POSIX filesystem only; a Windows drive mounted into WSL reports 777 for everything.
  const modeKnown = process.platform !== "win32" && !/^\/mnt\/[a-z]\//.test(file);
  const common = { name, ageDays: Math.max(0, Math.floor((now - entry.mtimeMs) / 86_400_000)) };
  // A link is not followed: Athena does not read files elsewhere. Its own mode says nothing about the file behind it.
  if (entry.isSymbolicLink()) return { ...common, state: "link", env: {}, secrets: [], loose: null };
  const text = entry.size > ENV_FILE_BYTES ? null : await readFile(file, "utf8").catch(() => null);
  const loose = modeKnown ? (entry.mode & 0o077) !== 0 : null;
  if (text == null) return { ...common, state: "unreadable", env: {}, secrets: [], loose };
  const env = parseEnv(text);
  return { ...common, state: "read", env, secrets: secretNames(env), loose };
}

/**
 * `loaded` is the settings as the running server holds them (Next has replaced `$NAME` in them by
 * then). Given, a secret is looked for in the built page under that value as well. Without it, a
 * value with a `$` in it cannot be compared, and the note says which ones were not.
 *
 * `probe` asks git about the files (see askGit); tests pass their own.
 */
export async function readCredentials(
  root: string,
  now = Date.now(),
  loaded?: Record<string, string | undefined>,
  probe: (root: string, names: string[]) => Promise<GitFacts> = askGit,
): Promise<CredentialReading> {
  const gitignore = await readFile(path.join(root, ".gitignore"), "utf8").catch(() => null);
  const bare: Omit<EnvFile, "ignored" | "tracked">[] = [];
  for (const name of ENV_FILES) {
    const file = await readEnvFile(root, name, now);
    if (file) bare.push(file);
  }
  // Git itself is asked where the folder is a repository; its answer covers what the text of
  // .gitignore cannot: a file that was committed before it was listed.
  const facts = await probe(root, bare.map((file) => file.name)).catch(() => null);
  const found: EnvFile[] = bare.map((file) => ({
    ...file,
    ignored: facts?.repo ? facts.ignored.includes(file.name) : gitignore == null ? null : gitIgnores(gitignore, file.name),
    tracked: facts?.repo ? facts.tracked.includes(file.name) : facts ? false : null,
  }));
  const read = found.filter((file) => file.state === "read");
  const holders = read.filter((file) => file.secrets.length);
  const links = found.filter((file) => file.state === "link");
  const unreadable = found.filter((file) => file.state === "unreadable");
  const secrets = [...new Set(holders.flatMap((file) => file.secrets))].sort();
  // What is compared against the built page: the value as written, and the value the server really holds.
  const pairs: [string, string][] = [];
  const dollar = new Set<string>();
  const short = new Set<string>();
  for (const file of holders) {
    for (const name of file.secrets) {
      const written = file.env[name];
      const held = loaded?.[name];
      const holds = typeof held === "string" && held.trim() !== "";
      if (holds && held !== written) pairs.push([name, held]);
      if (written.includes("$") && !holds) dollar.add(name);
      else if ((holds ? Math.min(written.length, held.length) : written.length) < COMPARE_MIN) short.add(name);
      else pairs.push([name, written]);
    }
  }
  const pool = holders.length ? holders : read;
  const modes = pool.map((file) => file.loose);
  const leaks = await findLeaks(root, pairs);
  const source = await scanSource(root);
  const base = {
    envFile: read.length > 0,
    files: found.map((file) => file.name),
    secrets,
    // The oldest file that holds a key: its keys are at least that old.
    ageDays: pool.length ? Math.max(...pool.map((file) => file.ageDays)) : null,
    looseMode: modes.includes(true) ? true : modes.includes(false) ? false : null,
    publicNames: [...new Set(read.flatMap((file) => publicSecretNames(file.env)))].sort(),
    bundleLeaks: leaks.leaked,
    sourceHits: source.hits,
    ignoredByGit: holders.length
      ? holders.some((file) => file.ignored === false || file.tracked === true)
        ? false
        : holders.every((file) => file.ignored === true)
          ? true
          : null
      : gitignore == null && !facts?.repo
        ? null
        : facts?.repo
          ? facts.ignored.includes(".env") || !found.some((file) => file.name === ".env")
            ? gitignore == null
              ? null
              : gitIgnores(gitignore, ".env")
            : false
          : gitIgnores(gitignore ?? "", ".env"),
  };
  const graded = gradeCredentials(base);
  const names = (list: EnvFile[]) => list.map((file) => file.name).join("、");
  const loose = holders.filter((file) => file.loose === true);
  const tracked = holders.filter((file) => file.tracked === true);
  const open = holders.filter((file) => file.ignored === false && file.tracked !== true);
  const stale = holders.filter((file) => file.ageDays > ROTATE_DAYS).sort((a, b) => b.ageDays - a.ageDays);
  const problems: string[] = [];
  if (base.bundleLeaks.length) problems.push(`${base.bundleLeaks.join("、")} 的值出现在浏览器会下载的文件里，马上到服务商那里作废并换新`);
  if (base.sourceHits.length) problems.push(`源码里有密钥样子的字符串（${base.sourceHits.slice(0, 4).map((hit) => `${hit.file}:${hit.line} ${hit.kind}`).join("；")}）。如果是真的，到服务商那里作废，换一把放进 .env，并把它从提交历史里清掉`);
  if (base.publicNames.length) problems.push(`${base.publicNames.join("、")} 用了 NEXT_PUBLIC_ 前缀，这个前缀会把值放进网页，去掉前缀并换一把新的`);
  if (loose.length) problems.push(`${names(loose)} 能被这台电脑上的其他账户读到，运行 chmod 600 ${loose.map((file) => file.name).join(" ")}`);
  if (tracked.length) problems.push(`${names(tracked)} 已经被 git 跟踪（提交过）。.gitignore 管不住已经跟踪的文件，以后每次改动都会进提交：运行 git rm --cached ${tracked.map((file) => file.name).join(" ")}，并把里面的密钥换掉`);
  if (open.length) problems.push(`git 没有忽略 ${names(open)}，密钥可能被提交出去：在 .gitignore 里加上它`);
  if (stale.length) problems.push(`${stale[0].name} 已经 ${stale[0].ageDays} 天没有改过，里面的密钥至少这么久没换；到服务商那里换一把，并把旧的作废`);
  // What was not checked is said, and keeps the item from being called fine.
  const several = (count: number) => (count === 1 ? "一个" : "几个");
  const unchecked = [
    // A linked file is not "no file": Next follows the link and loads what is behind it.
    links.length ? `${names(links)} 是一个链接。Athena 不跟着链接去读别处的文件，所以里面有没有密钥、别的账户读不读得到，这一项没有检查；链接指向的那个文件请你自己看一眼。` : "",
    unreadable.length ? `${names(unreadable)} 在那里，但这个账户读不了它（或者它大得不像一份设置文件），所以里面有没有密钥没有检查。` : "",
    dollar.size
      ? `${[...dollar].sort().join("、")} 的值里有 $，Next 会把它当成变量替换掉，终端里读不到替换后的值，所以这${several(dollar.size)}有没有进网页没有比对；在 Athena 的对话里说「体检」，会用服务实际拿到的值再比一次。`
      : "",
    short.size ? `${[...short].sort().join("、")} 的值不到 ${COMPARE_MIN} 个字符，太短，和普通文字分不开，所以这${several(short.size)}有没有进网页没有比对。` : "",
    secrets.length && !leaks.complete ? "构建产物太多，没有看完，所以「密钥没有进网页」这一条只查了一部分。" : "",
    source.skipped ? `源码里有 ${source.skipped} 个文件没有扫（单个文件超过 ${SCAN_FILE_BYTES / 1024} KB，或者文件太多）。` : "",
  ].join("");
  const notCompared = dollar.size + short.size;
  const fine = !found.length
    ? "没有 .env 文件，Athena 没有保存任何密钥；源码里也没有密钥样子的字符串。"
    : !secrets.length
      ? read.length
        ? `${names(read)} 里没有填任何密钥，源码里也没有密钥样子的字符串，没有可以泄露的东西。`
        : "源码里没有密钥样子的字符串。"
      : `${names(holders)} 里有 ${secrets.length} 个密钥（${secrets.join("、")}），${base.looseMode == null ? "文件权限在这种盘上读不出来（Windows，或挂进 WSL 的 Windows 盘），" : "只有你的账户能读，"}${notCompared === secrets.length || !leaks.complete ? "" : "没有进网页，"}${base.ageDays} 天内改过。服务商那边给这把密钥的权限范围我看不到，请在它的控制台里确认只开了 Athena 用得到的那一项。`;
  const grade: Grade = graded === "ok" && unchecked ? "unknown" : graded;
  const note = `${problems.length ? `${problems.join("；")}。` : fine}${unchecked}`;
  return { ...base, grade, note };
}
