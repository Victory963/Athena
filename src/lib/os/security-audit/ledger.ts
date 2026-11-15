import type { Fact, Inventory } from "./recon";

/**
 * The deterministic coverage ledger, in the skill's exact format
 * (RECONNAISSANCE.md, "Deterministic coverage ledger"). One unit per material
 * combination of entry surface, trust boundary and attack class; the in-app
 * audit always uses the quick profile, whose subsystem dimension is fixed.
 * The ledger is the coverage claim: a unit is closed only by paths and checks.
 */
export type Check = {
  agent_id: string;
  reviewed_paths: string[];
  invariant: string;
  method: "source" | "local";
  result: string;
  artifact: string | null;
};

export type UnitStatus = "planned" | "not_applicable" | "out_of_scope" | "in_progress" | "covered" | "candidate" | "blocked" | "deferred";

export type Unit = {
  coverage_id: string;
  canonical_refs: { surface: string; boundary: string; subsystem: string; attack_class: string };
  surface: string;
  boundary: string;
  subsystem: string;
  attack_class: string;
  starting_paths: string[];
  ordinary_attack_class_block: string | null;
  selected_companion_blocks: string[];
  excluded_blocks: { block: string; reason: string }[];
  prior_status: string;
  attempts: unknown[];
  wave: number;
  status: UnitStatus;
  agent_id: string | null;
  reviewed_paths: string[];
  local_checks: Check[];
  result_fingerprints: string[];
  unresolved: string[];
  /** Athena bookkeeping, outside the skill's semantic fields. */
  athena_rank: number;
  athena_facts: Fact[];
};

export const QUICK_SUBSYSTEM_REF = "profile/quick/all-in-scope-subsystems";
const QUICK_SUBSYSTEM_LABEL = "All in-scope subsystems (quick profile)";

const ORD = "ATTACK-CLASSES.md";
const WEB = "WEB-PROTOCOL-AND-AUTH.md";
const AI = "AI-AND-LLM.md";
const DESK = "DESKTOP-MOBILE-AND-LOCAL-IPC.md";
const CLIENT = "CLIENT-SIDE.md";
const SUPPLY = "SUPPLY-CHAIN-AND-RELEASE.md";

/** RFC 3986 percent-encoding of a canonical reference: only A-Z a-z 0-9 - . _ ~ stay as they are. */
export function encodeRef(value: string): string {
  let out = "";
  for (const byte of Buffer.from(value.normalize("NFC"), "utf8")) {
    const keep = (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a) || (byte >= 0x30 && byte <= 0x39) || byte === 0x2d || byte === 0x2e || byte === 0x5f || byte === 0x7e;
    out += keep ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

export function coverageId(refs: Unit["canonical_refs"]): string {
  return [refs.surface, refs.boundary, refs.subsystem, refs.attack_class].map(encodeRef).join("::");
}

/** A selected companion class brings its file's Core discipline, Universal moves and Validation rules. */
export function companionBlocks(classRefs: string[]): string[] {
  const blocks: string[] = [];
  for (const ref of classRefs) {
    const file = ref.slice(0, ref.indexOf("#"));
    for (const block of [`${file}#Core discipline`, ref, `${file}#Universal moves`, `${file}#Validation rules`]) {
      if (!blocks.includes(block)) blocks.push(block);
    }
  }
  return blocks;
}

type Seed = {
  surface: [label: string, ref: string];
  boundary: [label: string, ref: string];
  attack: [label: string, ref: string];
  ordinary: string | null;
  companions: string[];
  paths: string[];
  rank: number;
  facts: Fact[];
};

const byFile = (facts: Fact[]) => {
  const map = new Map<string, Fact[]>();
  for (const fact of facts) map.set(fact.path, [...(map.get(fact.path) ?? []), fact]);
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
};

const NOT_INVENTORIED: [string, string][] = [
  ["CLOUD-AND-DEPLOYMENT.md", "The in-app audit reads application source only; cloud identity, infrastructure and container definitions are not inventoried."],
  ["PROTOCOLS-RPC-AND-MESSAGING.md", "The in-app reconnaissance has no pattern for RPC, brokers or queues; none is inventoried."],
  ["MEMORY-SAFETY-AND-BINARY.md", "The in-app audit reads TypeScript, JavaScript and Python source only; native code is not inventoried."],
  ["RESOURCE-EXHAUSTION-AND-AVAILABILITY.md", "The in-app reconnaissance has no pattern for untrusted work amplification; it is not inventoried."],
  ["DATA-ISOLATION-AND-LIFECYCLE.md", "The in-app reconnaissance has no pattern for tenant or object isolation; it is not inventoried."],
];

/**
 * Seed units from the inventory with a fixed mapping from kinds of facts to
 * attack-class blocks. Lower rank is hunted first: surfaces a remote party can
 * reach, then boundaries around actions and secrets, then hygiene.
 */
export function seedUnits(inventory: Inventory): Unit[] {
  const seeds: Seed[] = [];
  const guard: [string, string] = inventory.middleware
    ? ["Request guard applied by the middleware", inventory.middleware.guard ?? `${inventory.middleware.path}#middleware`]
    : ["No middleware found: each handler is its own boundary", "package.json#no middleware"];
  const guardPaths = inventory.middleware ? [inventory.middleware.path, ...(inventory.middleware.guard ? [inventory.middleware.guard.split("#")[0]] : [])] : [];
  if (inventory.middleware) {
    seeds.push({ surface: ["Middleware: every matched request", `${inventory.middleware.path}#middleware`], boundary: guard, attack: ["Host and forwarded-header trust", `${WEB}#Host and forwarded-header trust`], ordinary: null, companions: [`${WEB}#Host and forwarded-header trust`], paths: guardPaths, rank: 1, facts: [] });
  }
  for (const action of inventory.actions) {
    seeds.push({ surface: ["Server actions posted to page routes", `${action.path}#server actions`], boundary: guard, attack: ["Ordinary CSRF", `${WEB}#Ordinary CSRF`], ordinary: `${ORD}#Access control`, companions: [`${WEB}#Ordinary CSRF`], paths: [action.path, ...guardPaths], rank: 1, facts: [{ path: action.path, line: action.line, text: action.names.join(", ") }] });
  }
  const reads: typeof inventory.routes = [];
  for (const route of inventory.routes) {
    const writes = route.methods.filter((method) => method !== "GET" && method !== "HEAD" && method !== "OPTIONS");
    if (route.methods.includes("GET")) reads.push(route);
    for (const method of writes) {
      seeds.push({ surface: [`${method} ${route.path}`, `${route.path}#${method}`], boundary: guard, attack: ["Access control", `${ORD}#Access control`], ordinary: `${ORD}#Access control`, companions: [], paths: [route.path, ...guardPaths], rank: 2, facts: [{ path: route.path, line: route.line, text: method }] });
    }
  }
  if (reads.length) {
    seeds.push({ surface: ["Read routes (GET)", `${reads[0].path}#GET`], boundary: guard, attack: ["Feature abuse and data leakage", `${ORD}#Feature abuse and data leakage`], ordinary: `${ORD}#Feature abuse and data leakage`, companions: [], paths: [...reads.map((route) => route.path), ...guardPaths], rank: 3, facts: reads.map((route) => ({ path: route.path, line: route.line, text: "GET" })) });
  }
  for (const [file, facts] of byFile([...inventory.exec, ...inventory.shell])) {
    seeds.push({ surface: [`Child processes started in ${file}`, `${file}#child processes`], boundary: ["Arguments and environment given to child processes", `${file}#arguments and environment`], attack: ["Injection", `${ORD}#Injection`], ordinary: `${ORD}#Injection`, companions: [], paths: [file], rank: 2, facts });
  }
  for (const [file, facts] of byFile(inventory.modelCalls)) {
    seeds.push({ surface: [`Model requests in ${file}`, `${file}#model requests`], boundary: ["Prompt assembly and what is done with the reply", `${file}#prompt assembly`], attack: ["Indirect injection through retrieved or ingested content", `${AI}#Indirect injection through retrieved or ingested content`], ordinary: null, companions: [`${AI}#Indirect injection through retrieved or ingested content`, `${AI}#Excessive agency and confused-deputy authority`], paths: [file], rank: 2, facts });
  }
  for (const [file, facts] of byFile(inventory.fetches)) {
    seeds.push({ surface: [`Outbound requests in ${file}`, `${file}#outbound requests`], boundary: ["Destination and headers of outbound requests", `${file}#destination and headers`], attack: ["Resource and file handling", `${ORD}#Resource and file handling`], ordinary: `${ORD}#Resource and file handling`, companions: [], paths: [file], rank: 3, facts });
  }
  for (const [file, facts] of byFile(inventory.secrets.map((item) => ({ path: item.path, line: item.line, text: item.name })))) {
    seeds.push({ surface: [`Secret-like settings read in ${file}`, `${file}#secret settings`], boundary: ["Secrets reach only their intended destination", `${file}#secret use`], attack: ["Cryptography and secrets", `${ORD}#Cryptography and secrets`], ordinary: `${ORD}#Cryptography and secrets`, companions: [], paths: [file], rank: 3, facts });
  }
  for (const [file, facts] of byFile(inventory.ipc.filter((item) => /ipcMain/.test(item.text)))) {
    seeds.push({ surface: [`IPC handlers in ${file}`, `${file}#ipcMain`], boundary: ["Who may send on each channel", `${file}#sender checks`], attack: ["IPC peer-authentication gaps", `${DESK}#IPC peer-authentication gaps`], ordinary: null, companions: [`${DESK}#IPC peer-authentication gaps`], paths: [file], rank: 2, facts });
  }
  for (const [file, facts] of byFile(inventory.permissions)) {
    seeds.push({ surface: [`Permission handlers in ${file}`, `${file}#permission handlers`], boundary: ["Which page is granted which capability", `${file}#permission grants`], attack: ["Over-broad native bridge capabilities", `${DESK}#Over-broad native bridge capabilities`], ordinary: null, companions: [`${DESK}#Over-broad native bridge capabilities`], paths: [file], rank: 2, facts });
  }
  for (const [file, facts] of byFile(inventory.writes)) {
    seeds.push({ surface: [`File writes in ${file}`, `${file}#file writes`], boundary: ["Paths written and who owns them", `${file}#paths and ownership`], attack: ["Local file ownership and TOCTOU", `${DESK}#Local file ownership and TOCTOU`], ordinary: null, companions: [`${DESK}#Local file ownership and TOCTOU`], paths: [file], rank: 4, facts });
  }
  for (const [file, facts] of byFile([...inventory.html, ...inventory.evals])) {
    seeds.push({ surface: [`Raw HTML or dynamic evaluation in ${file}`, `${file}#raw sinks`], boundary: ["Only constant or escaped content reaches the sink", `${file}#sink input`], attack: ["DOM-based XSS", `${CLIENT}#DOM-based XSS`], ordinary: `${ORD}#Injection`, companions: [`${CLIENT}#DOM-based XSS`], paths: [file], rank: 3, facts });
  }
  for (const [file, facts] of byFile(inventory.storage)) {
    seeds.push({ surface: [`Browser storage in ${file}`, `${file}#browser storage`], boundary: ["What is kept in the browser and who can read it", `${file}#stored data`], attack: ["Browser-storage disclosure and stale authorization", `${CLIENT}#Browser-storage disclosure and stale authorization`], ordinary: null, companions: [`${CLIENT}#Browser-storage disclosure and stale authorization`], paths: [file], rank: 5, facts });
  }
  if (inventory.scripts.length) {
    seeds.push({ surface: ["Dependency manifest and scripts", "package.json#scripts"], boundary: [inventory.lockfile ? "Lockfile-pinned resolution" : "No lockfile", inventory.lockfile ? "package-lock.json#lockfileVersion" : "package.json#dependencies"], attack: ["Dependency source and namespace confusion", `${SUPPLY}#Dependency source and namespace confusion`], ordinary: null, companions: [`${SUPPLY}#Dependency source and namespace confusion`], paths: ["package.json"], rank: 5, facts: [] });
  }
  const obvious: Seed = { surface: ["Whole repository: basic exposures", "package.json#name"], boundary: [inventory.ignoreFile ? "Ignore rules and tracked files" : "No ignore file", inventory.ignoreFile ? ".gitignore#rules" : "package.json#files"], attack: ["Obvious things", `${ORD}#Obvious things`], ordinary: `${ORD}#Obvious things`, companions: [], paths: ["package.json"], rank: 5, facts: [...inventory.secrets.slice(0, 12).map((item) => ({ path: item.path, line: item.line, text: item.name })), ...inventory.evals] };
  seeds.push(obvious);

  const usedFiles = new Set(seeds.flatMap((seed) => seed.companions.map((ref) => ref.slice(0, ref.indexOf("#")))));
  const exclusions: { block: string; reason: string }[] = NOT_INVENTORIED.map(([file, reason]) => ({ block: `${file}#Core discipline`, reason }));
  const absent: [string, string][] = [
    [AI, "Reconnaissance found no model request site."],
    [WEB, "Reconnaissance found no middleware or server action."],
    [DESK, "Reconnaissance found no IPC handler, permission handler or file write."],
    [CLIENT, "Reconnaissance found no raw HTML sink, dynamic evaluation or browser storage use."],
    [SUPPLY, "Reconnaissance found no package manifest with scripts."],
  ];
  for (const [file, reason] of absent) if (!usedFiles.has(file)) exclusions.push({ block: `${file}#Core discipline`, reason });

  const units = seeds.map((seed): Unit => {
    const refs = { surface: seed.surface[1], boundary: seed.boundary[1], subsystem: QUICK_SUBSYSTEM_REF, attack_class: seed.attack[1] };
    return {
      coverage_id: coverageId(refs),
      canonical_refs: refs,
      surface: seed.surface[0],
      boundary: seed.boundary[0],
      subsystem: QUICK_SUBSYSTEM_LABEL,
      attack_class: seed.attack[0],
      starting_paths: [...new Set(seed.paths)],
      ordinary_attack_class_block: seed.ordinary,
      selected_companion_blocks: companionBlocks(seed.companions),
      excluded_blocks: seed === obvious ? exclusions : [],
      prior_status: "none",
      attempts: [],
      wave: 1,
      status: "planned",
      agent_id: null,
      reviewed_paths: [],
      local_checks: [],
      result_fingerprints: [],
      unresolved: [],
      athena_rank: seed.rank,
      athena_facts: seed.facts.slice(0, 24),
    };
  });
  const seen = new Set<string>();
  return units.filter((unit) => (seen.has(unit.coverage_id) ? false : (seen.add(unit.coverage_id), true))).sort((a, b) => (a.coverage_id < b.coverage_id ? -1 : 1));
}

/** Hunting order: rank first, then coverage_id, so runs are deterministic (HUNTING.md). */
export function huntingOrder(units: Unit[]): Unit[] {
  return units.filter((unit) => unit.status === "planned").sort((a, b) => a.athena_rank - b.athena_rank || (a.coverage_id < b.coverage_id ? -1 : 1));
}

export function countByStatus(units: Unit[]): Record<UnitStatus, number> {
  const counts = { planned: 0, not_applicable: 0, out_of_scope: 0, in_progress: 0, covered: 0, candidate: 0, blocked: 0, deferred: 0 } as Record<UnitStatus, number>;
  for (const unit of units) counts[unit.status] += 1;
  return counts;
}

/** Give up on a unit without hiding it: unassigned, no evidence, and the reason. */
export function defer(unit: Unit, reason: string) {
  unit.status = "deferred";
  unit.agent_id = null;
  unit.reviewed_paths = [];
  unit.local_checks = [];
  unit.result_fingerprints = [];
  unit.unresolved = [reason];
}
