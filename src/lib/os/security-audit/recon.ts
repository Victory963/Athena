import { lstat, readFile, readdir } from "fs/promises";
import path from "path";

/**
 * Phase 1 of the security audit, as far as it can be done without a model:
 * a deterministic, read-only inventory of the owner's own repository — entry
 * surfaces and security-relevant sinks, each with a repository-relative
 * file and line. Nothing is executed, nothing is fetched, no symlink is
 * followed, and the walk is bounded. It reads this repository only.
 */
export type Fact = { path: string; line: number; text: string };

export type Inventory = {
  root: string;
  repo: string;
  sourceRef: { commit: string | null; dirty: null };
  files: number;
  bytes: number;
  truncated: boolean;
  routes: { path: string; methods: string[]; line: number }[];
  actions: { path: string; names: string[]; line: number }[];
  middleware: { path: string; guard: string | null; matcher: boolean } | null;
  exec: Fact[];
  shell: Fact[];
  fetches: Fact[];
  modelCalls: Fact[];
  urls: { host: string; path: string; line: number }[];
  writes: Fact[];
  secrets: { name: string; path: string; line: number }[];
  env: string[];
  ipc: (Fact & { channel: string })[];
  permissions: Fact[];
  html: Fact[];
  evals: Fact[];
  storage: Fact[];
  scripts: { name: string; command: string }[];
  lockfile: boolean;
  ignoreFile: boolean;
};

const DIRS = ["src", "electron", "scripts", "prisma", "app", "pages", "lib", "server"];
const ROOT_FILES = ["package.json", "next.config.ts", "next.config.js", "next.config.mjs", "middleware.ts", ".env.example"];
const SKIP = new Set(["node_modules", ".next", ".cache", ".git", "vendor", "docs", "dist", "build", "coverage", "migrations"]);
const EXT = /\.(ts|tsx|cjs|mjs|js|jsx|py)$/;
/** Test files quote the very patterns reconnaissance looks for; they are not entry surfaces. */
const TESTS = /(^|\/)(__tests__|tests?)\/|\.(test|spec)\.[a-z]+$|(^|\/)self-check[^/]*$/;
const MAX_FILES = 2000;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILE = 400 * 1024;
const MAX_FACTS = 400;

async function walk(root: string, rel: string, out: string[]) {
  if (out.length >= MAX_FILES) return;
  let names: string[] = [];
  try {
    names = (await readdir(path.join(root, rel))).sort();
  } catch {
    return;
  }
  for (const name of names) {
    if (SKIP.has(name)) continue;
    const child = rel ? `${rel}/${name}` : name;
    let stat;
    try {
      stat = await lstat(path.join(root, child));
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) await walk(root, child, out);
    else if (stat.isFile() && EXT.test(name) && !TESTS.test(child) && stat.size <= MAX_FILE) out.push(child);
    if (out.length >= MAX_FILES) return;
  }
}

/** The commit the worktree is on, read from .git without running git. Null when it cannot be read. */
async function headCommit(root: string): Promise<string | null> {
  try {
    let gitDir = path.join(root, ".git");
    const stat = await lstat(gitDir);
    if (stat.isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(await readFile(gitDir, "utf8"));
      if (!pointer) return null;
      gitDir = path.resolve(root, pointer[1].trim());
    }
    const head = (await readFile(path.join(gitDir, "HEAD"), "utf8")).trim();
    if (/^[0-9a-f]{40}$/.test(head)) return head;
    const ref = /^ref:\s*(\S+)$/.exec(head)?.[1];
    if (!ref || ref.includes("..")) return null;
    const common = await readFile(path.join(gitDir, "commondir"), "utf8").then((text) => path.resolve(gitDir, text.trim())).catch(() => gitDir);
    const loose = await readFile(path.join(common, ref), "utf8").catch(() => "");
    if (/^[0-9a-f]{40}/.test(loose)) return loose.slice(0, 40);
    const packed = await readFile(path.join(common, "packed-refs"), "utf8").catch(() => "");
    return new RegExp(`^([0-9a-f]{40}) ${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").exec(packed)?.[1] ?? null;
  } catch {
    return null;
  }
}

const cut = (line: string) => Array.from(line.trim()).slice(0, 160).join("").trim();

/** Scan one source file. Exported so the patterns can be tested on sample text. */
export function scanSource(file: string, source: string, into: Inventory) {
  const lines = source.split(/\r?\n/);
  const usesChild = /(from\s+|require\(\s*|import\(\s*)["'](node:)?child_process["']/.test(source);
  const usesFs = /["'](node:)?fs(\/promises)?["']/.test(source);
  const add = <T>(list: T[], item: T) => {
    if (list.length < MAX_FACTS) list.push(item);
  };
  if (/(^|\/)app\/api\/.*\/route\.tsx?$/.test(file) || /(^|\/)pages\/api\//.test(file)) {
    const methods: string[] = [];
    let first = 0;
    lines.forEach((line, index) => {
      const hit = /^export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/.exec(line);
      if (hit) {
        methods.push(hit[1]);
        if (!first) first = index + 1;
      }
    });
    if (methods.length) add(into.routes, { path: file, methods, line: first });
  }
  if (/^\s*["']use server["']/.test(lines.find((line) => line.trim() !== "") ?? "")) {
    const names: string[] = [];
    let first = 0;
    lines.forEach((line, index) => {
      const hit = /^export\s+async\s+function\s+(\w+)/.exec(line);
      if (hit) {
        names.push(hit[1]);
        if (!first) first = index + 1;
      }
    });
    if (names.length) add(into.actions, { path: file, names, line: first });
  }
  if (/(^|\/)middleware\.ts$/.test(file) && !into.middleware) {
    const guard = /import\s*\{\s*(\w+)[^}]*\}\s*from\s*["'](@\/[^"']+|\.{1,2}\/[^"']+)["']/.exec(source);
    const guardPath = guard ? guard[2].replace(/^@\//, "src/").replace(/^\.\//, `${path.posix.dirname(file)}/`) : null;
    into.middleware = { path: file, guard: guard && guardPath ? `${guardPath}.ts#${guard[1]}` : null, matcher: /matcher\s*:/.test(source) };
  }
  lines.forEach((line, index) => {
    const at = index + 1;
    const fact = { path: file, line: at, text: cut(line) };
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    // `regex.exec(` is not a child process: a bare `exec(` counts only when nothing precedes it.
    if (usesChild && /(?:\b(?:execFile|execFileSync|spawn|spawnSync|execSync|fork)|(?<![.\w])exec)\s*\(/.test(line)) add(into.exec, fact);
    if (/\bshell\s*:\s*(true|process\.platform)/.test(line)) add(into.shell, fact);
    if (/\bfetch\s*\(/.test(line)) add(into.fetches, fact);
    if (/chat\/completions|\/api\/chat\b|\/api\/generate\b/.test(line)) add(into.modelCalls, fact);
    for (const url of line.match(/https?:\/\/[A-Za-z0-9.-]+(?::\d+)?/g) ?? []) {
      const host = url.replace(/^https?:\/\//, "");
      if (into.urls.length < MAX_FACTS && !into.urls.some((item) => item.host === host && item.path === file)) into.urls.push({ host, path: file, line: at });
    }
    if (usesFs && /\b(writeFile|writeFileSync|appendFile|appendFileSync|mkdir|mkdirSync|unlink|unlinkSync|rm|rmSync|rename|renameSync|copyFile|copyFileSync|createWriteStream)\s*\(/.test(line)) add(into.writes, fact);
    for (const hit of line.matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)|process\.env\[\s*["']([^"']+)["']\s*\]|["']([A-Z][A-Z0-9_]*_(?:KEY|TOKEN|SECRET|PASSWORD))["']/g)) {
      const name = hit[1] ?? hit[2] ?? hit[3];
      if (!into.env.includes(name)) into.env.push(name);
      if (/(KEY|TOKEN|SECRET|PASSWORD)$/.test(name) && !into.secrets.some((item) => item.name === name && item.path === file)) add(into.secrets, { name, path: file, line: at });
    }
    const ipc = /ipc(?:Main|Renderer)\.(?:handle|on|invoke|send)\(\s*["'`]([^"'`]+)/.exec(line);
    if (ipc) add(into.ipc, { ...fact, channel: ipc[1] });
    if (/set(PermissionRequest|PermissionCheck|DisplayMediaRequest)Handler\s*\(/.test(line)) add(into.permissions, fact);
    // `[S]` keeps this line from matching itself when reconnaissance reads its own source.
    if (/dangerously[S]etInnerHTML|\.innerHTML\s*=|document\.write\s*\(/.test(line)) add(into.html, fact);
    if (/\beval\s*\(|new Function\s*\(|vm\.runIn/.test(line)) add(into.evals, fact);
    if (/\b(localStorage|sessionStorage)\s*\./.test(line)) add(into.storage, fact);
  });
}

export function emptyInventory(root: string): Inventory {
  return {
    root,
    repo: path.basename(root),
    sourceRef: { commit: null, dirty: null },
    files: 0,
    bytes: 0,
    truncated: false,
    routes: [],
    actions: [],
    middleware: null,
    exec: [],
    shell: [],
    fetches: [],
    modelCalls: [],
    urls: [],
    writes: [],
    secrets: [],
    env: [],
    ipc: [],
    permissions: [],
    html: [],
    evals: [],
    storage: [],
    scripts: [],
    lockfile: false,
    ignoreFile: false,
  };
}

/** Inventory of the repository at `root` (this repository). */
export async function reconRepo(root = process.cwd()): Promise<Inventory> {
  const inventory = emptyInventory(root);
  inventory.sourceRef.commit = await headCommit(root);
  const files: string[] = [];
  for (const dir of DIRS) await walk(root, dir, files);
  for (const name of ROOT_FILES) {
    const stat = await lstat(path.join(root, name)).catch(() => null);
    if (stat?.isFile() && EXT.test(name)) files.push(name);
  }
  inventory.truncated = files.length >= MAX_FILES;
  for (const file of files.sort()) {
    if (inventory.bytes >= MAX_BYTES) {
      inventory.truncated = true;
      break;
    }
    const source = await readFile(path.join(root, file), "utf8").catch(() => null);
    if (source == null) continue;
    inventory.files += 1;
    inventory.bytes += source.length;
    scanSource(file, source, inventory);
  }
  try {
    const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> };
    inventory.scripts = Object.entries(manifest.scripts ?? {}).map(([name, command]) => ({ name, command: String(command).slice(0, 160) }));
  } catch {
    // no manifest: nothing to list
  }
  inventory.lockfile = Boolean(await lstat(path.join(root, "package-lock.json")).catch(() => null));
  inventory.ignoreFile = Boolean(await lstat(path.join(root, ".gitignore")).catch(() => null));
  inventory.env.sort();
  return inventory;
}

const uniq = (list: string[]) => [...new Set(list)];

/** A short architecture summary derived from the inventory alone. It states facts; it judges nothing. */
export function architectureSummary(inventory: Inventory): string {
  const hosts = uniq(inventory.urls.map((item) => item.host)).slice(0, 14);
  const lines = [
    `# ${inventory.repo} — reconnaissance summary (deterministic, source only)`,
    "",
    `Source ref: ${inventory.sourceRef.commit ?? "unknown"}; whether the worktree is dirty is not checked (Athena does not run git). ${inventory.files} source files read${inventory.truncated ? " (walk truncated at its limit)" : ""}.`,
    "",
    "## Entry surfaces",
    inventory.middleware ? `- Middleware: \`${inventory.middleware.path}\`${inventory.middleware.guard ? `, calling \`${inventory.middleware.guard}\`` : ""}${inventory.middleware.matcher ? ", with a matcher" : ""}.` : "- No middleware file found.",
    `- ${inventory.routes.length} API route file(s): ${inventory.routes.map((route) => `\`${route.path}\` (${route.methods.join(", ")})`).join("; ") || "none"}.`,
    `- Server actions: ${inventory.actions.map((item) => `\`${item.path}\` (${item.names.join(", ")})`).join("; ") || "none"}.`,
    `- IPC channels: ${uniq(inventory.ipc.map((item) => item.channel)).join(", ") || "none"}; permission handlers at ${inventory.permissions.length} place(s).`,
    "",
    "## Sinks",
    `- Child processes started in: ${uniq(inventory.exec.map((item) => item.path)).join(", ") || "none"}${inventory.shell.length ? `; a shell option appears in ${uniq(inventory.shell.map((item) => item.path)).join(", ")}` : ""}.`,
    `- Outbound requests in: ${uniq(inventory.fetches.map((item) => item.path)).join(", ") || "none"}; hosts named in source: ${hosts.join(", ") || "none"}.`,
    `- Model requests in: ${uniq(inventory.modelCalls.map((item) => item.path)).join(", ") || "none"}.`,
    `- File writes in: ${uniq(inventory.writes.map((item) => item.path)).join(", ") || "none"}.`,
    `- Secret-like settings read: ${uniq(inventory.secrets.map((item) => item.name)).join(", ") || "none"}.`,
    `- Raw HTML sinks: ${inventory.html.length}; dynamic evaluation: ${inventory.evals.length}; browser storage use in ${uniq(inventory.storage.map((item) => item.path)).length} file(s).`,
    "",
    "## Limits of this summary",
    "It lists what fixed patterns found. It does not establish which controls protect a surface; that is the hunter's and the verifier's work, and anything needing execution or a deployment fact stays `needs_validation`.",
  ];
  return lines.join("\n");
}
