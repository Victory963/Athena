import { createHash, randomBytes } from "crypto";
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from "fs/promises";
import { writeAtomic } from "./atomic";
import path from "path";
import type { BreakerDecision } from "@/lib/os/local-breaker";

/**
 * Canary files: an early warning for the ransomware case.
 *
 * In the incident the Bank of Japan described, nobody was watching when files
 * started to be encrypted. A canary is a small file nobody has a reason to
 * touch. Athena plants a pair in each watched folder, remembers their hashes,
 * and looks at them on every watch poll. A canary that is rewritten, deleted
 * or renamed while its folder is still there is something a person should
 * hear about at once: bulk encryption reaches such files early because one
 * name sorts first in the folder and the other last.
 *
 * The record of what was planted sits in Athena's state folder, next to one
 * pair of canaries, so whatever rewrites those can rewrite the record too. A
 * record that can no longer be read, or that is gone while the canaries are
 * still there, is therefore a trip in its own right. It is never taken for a
 * first run, and nothing is planted over it.
 *
 * Limits, stated plainly: a canary sees only the folders it sits in, it can be
 * skipped by software that knows the names, and the owner can trip it by
 * tidying up. It is a tripwire, not protection: nothing is blocked, nothing is
 * deleted, and no file other than Athena's own canaries is ever read.
 */
export const CANARY_NAMES = ["!athena-canary-do-not-edit.docx", "~athena-canary-do-not-edit.xlsx"];
const HEADER = "Athena canary file. Do not edit, move or delete.\nAthena 的诱饵文件。请不要编辑、移动或删除。\nAthena の見張り用ファイルです。編集・移動・削除しないでください。\n";
/** A canary is a few kilobytes. Anything larger under its name is not read. */
const MAX_CANARY_BYTES = 1_000_000;

export type Canary = { path: string; sha256: string; bytes: number; plantedAt: string };
export type CanaryState = { version: 1; items: Canary[] };
/**
 * `record` marks a trip on the record file itself rather than on a canary. `was` names what was
 * there before the trip (the start of the planted file's hash): a canary planted afresh after a
 * reset is a different one, so a second trip on the same path is announced again.
 */
export type Trip = { path: string; how: "changed" | "missing" | "renamed"; record?: true; was?: string };
/**
 * ok       the record was read
 * absent   no record and no canaries of Athena's own: nothing was ever planted
 * damaged  a record is there but cannot be read as one
 * missing  no record, although Athena's own canary folder is not empty
 */
export type RecordHealth = "ok" | "absent" | "damaged" | "missing";
/**
 * `armed` counts the canaries on record in folders that are watched; `away` is how many of those sit
 * in a folder that cannot be reached right now (they were not looked at); `stale` is how many the
 * record holds in folders that are no longer in the owner's list (they are not watched any more).
 */
export type CanaryReading = { armed: number; tripped: Trip[]; unreachable: string[]; record: RecordHealth; away: number; stale: number };

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const empty = (): CanaryState => ({ version: 1, items: [] });
/** Athena's own canary folder sits beside the record. */
const ownFolder = (stateFile: string) => path.join(path.dirname(stateFile), "canary");

/** Somebody is writing the record right now (the lock is there and fresh). */
async function beingWritten(stateFile: string): Promise<boolean> {
  return lstat(`${stateFile}.lock`).then(
    (entry) => Date.now() - entry.mtimeMs < LOCK_STALE_MS,
    () => false,
  );
}

/**
 * `mine`: the caller holds the lock itself, so a fresh lock does not mean somebody else is writing.
 *
 * `folders` is the list the settings give (Athena's own folder and what the owner listed). When it
 * is given, an entry of the record counts only if it lies in one of those folders. The record sits
 * in the state folder and can be edited by whatever can write there; the list comes from the
 * settings. So an edited record cannot make Athena watch, or name, a folder the owner never listed.
 */
async function readRecord(stateFile: string, mine = false, folders?: string[]): Promise<{ state: CanaryState; health: RecordHealth; raw: string | null; stale: number }> {
  const writing = async () => !mine && (await beingWritten(stateFile));
  let text: string;
  try {
    const entry = await lstat(stateFile);
    if (!entry.isFile() || entry.size > 2_000_000) return { state: empty(), health: "damaged", raw: null, stale: 0 };
    text = await readFile(stateFile, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return { state: empty(), health: "damaged", raw: null, stale: 0 };
    const own = await readdir(ownFolder(stateFile)).catch(() => [] as string[]);
    // A first planting writes the record before any file; while it runs, files without a record are not a finding.
    return { state: empty(), health: own.length && !(await writing()) ? "missing" : "absent", raw: null, stale: 0 };
  }
  try {
    const json = JSON.parse(text) as { items?: unknown } | null;
    if (!json || typeof json !== "object" || !Array.isArray(json.items)) return { state: empty(), health: "damaged", raw: text, stale: 0 };
    // A record is honoured only for a file that carries a canary name: a tampered state file
    // cannot point the check, or the reset, at anything else.
    const usable = json.items.filter(
      (item): item is Canary =>
        Boolean(item) &&
        typeof (item as Canary).path === "string" &&
        path.isAbsolute((item as Canary).path) &&
        CANARY_NAMES.includes(path.basename((item as Canary).path)) &&
        /^[0-9a-f]{64}$/.test(String((item as Canary).sha256)),
    );
    // Entries were listed and not one of them is usable: the record was rewritten.
    if (json.items.length && !usable.length) return { state: empty(), health: "damaged", raw: text, stale: 0 };
    const listed = folders ? new Set(folders) : null;
    const items = listed ? usable.filter((item) => listed.has(path.dirname(item.path))) : usable;
    // An empty record beside canary files of Athena's own, with nobody writing: a reset or a planting
    // that never finished, or a record somebody emptied. Either way the files are no longer watched.
    if (!usable.length && !(await writing())) {
      const own = await readdir(ownFolder(stateFile)).catch(() => [] as string[]);
      if (own.some((name) => CANARY_NAMES.includes(name))) return { state: empty(), health: "missing", raw: text, stale: 0 };
    }
    return { state: { version: 1, items }, health: "ok", raw: text, stale: usable.length - items.length };
  } catch {
    return { state: empty(), health: "damaged", raw: text, stale: 0 };
  }
}

export async function loadCanaries(stateFile: string, folders?: string[]): Promise<CanaryState> {
  return (await readRecord(stateFile, false, folders)).state;
}

async function saveCanaries(stateFile: string, state: CanaryState) {
  await writeAtomic(stateFile, JSON.stringify(state, null, 1));
}

/**
 * One writer of the record at a time. The watch poll, the chat check and the terminal command
 * can all plant; two at once would each save their own half and leave canaries nobody watches.
 * The lock is a file created exclusively; one left by a process that died is taken over after
 * half a minute.
 *
 * A writer that finds the lock taken waits. It gives up only when the same holder has kept the
 * lock for five seconds: every time the lock changes hands the wait starts over, so standing in a
 * queue behind several writers on a slow disk is not taken for a lock that is stuck.
 */
const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_MS = 5_000;

async function withLock<T>(stateFile: string, work: () => Promise<T>, waitMs = LOCK_WAIT_MS, clock: () => number = Date.now): Promise<T> {
  const lock = `${stateFile}.lock`;
  // What this holder wrote into the lock. Two waiters can both find a lock stale and both remove it;
  // the one whose mark is no longer in the file a moment later knows it lost and waits again.
  const mark = `${process.pid}.${randomBytes(6).toString("hex")}`;
  const held = () =>
    readFile(lock, "utf8").then(
      (text) => text === mark,
      () => false,
    );
  await mkdir(path.dirname(stateFile), { recursive: true });
  // `clock` measures the wait. The self-check passes its own, so that a stall of the machine cannot decide a test.
  let deadline = clock() + waitMs;
  let lastHolder = "";
  for (;;) {
    let tookOver = false;
    try {
      await writeFile(lock, mark, { flag: "wx" });
    } catch {
      const age = await lstat(lock).then(
        (entry) => Date.now() - entry.mtimeMs,
        () => 0,
      );
      if (age > LOCK_STALE_MS) {
        await unlink(lock).catch(() => undefined);
        tookOver = true;
      }
      if (!tookOver) {
        const holder = await readFile(lock, "utf8").catch(() => "");
        if (holder !== lastHolder) {
          lastHolder = holder;
          deadline = clock() + waitMs;
        }
        if (clock() > deadline) throw new Error("the canary record is in use by another process");
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      continue;
    }
    // Settle: if another waiter removed this lock as "stale" in the same instant, its own mark is there now.
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (await held()) break;
    if (clock() > deadline) throw new Error("the canary record is in use by another process");
  }
  try {
    return await work();
  } finally {
    if (await held()) await unlink(lock).catch(() => undefined);
  }
}

/** The same lock, for the self-check, which drives it with slow writers, a shorter wait and a clock of its own. */
export const withCanaryLock = withLock;

/** Entries of the owner's list that are not absolute paths ("~/Documents", "Documents"). They are not used, and the check says so. */
export function ignoredCanaryEntries(listed: string | undefined): string[] {
  return (listed ?? "")
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter((item) => item && !path.isAbsolute(item));
}

/** The folders that get canaries: Athena's own state folder always, plus the folders the owner lists. */
export function canaryFolders(stateDir: string, listed: string | undefined): string[] {
  const extra = (listed ?? "")
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter((item) => item && path.isAbsolute(item));
  return [...new Set([path.join(stateDir, "canary"), ...extra.map((item) => path.resolve(item))])];
}

async function plant(stateFile: string, folders: string[], now: Date): Promise<{ planted: number; armed: number; skipped: string[] }> {
  // The whole record, also what lies in folders no longer listed: it is written back as it is.
  const { state, health } = await readRecord(stateFile, true);
  // A record that is damaged or gone is a finding. Planting now would bury it.
  if (health === "damaged" || health === "missing") return { planted: 0, armed: 0, skipped: [] };
  // The record is written before the first file. A reader that comes in between sees an empty record,
  // not canary files without one, which would look like a record that went missing.
  if (health === "absent") await saveCanaries(stateFile, state);
  const known = new Set(state.items.map((item) => item.path));
  const skipped: string[] = [];
  let planted = 0;
  for (const folder of folders) {
    const own = folder === folders[0];
    try {
      if (own) await mkdir(folder, { recursive: true });
      if (!(await lstat(folder)).isDirectory()) throw new Error("not a directory");
    } catch {
      skipped.push(folder);
      continue;
    }
    for (const name of CANARY_NAMES) {
      const file = path.join(folder, name);
      if (known.has(file)) continue;
      const body = Buffer.concat([Buffer.from(HEADER, "utf8"), randomBytes(2048 + Math.floor(Math.random() * 2048))]);
      try {
        await writeFile(file, body, { flag: "wx" });
      } catch {
        skipped.push(file);
        continue;
      }
      state.items.push({ path: file, sha256: sha256(body), bytes: body.length, plantedAt: now.toISOString() });
      known.add(file);
      planted += 1;
    }
  }
  if (planted) await saveCanaries(stateFile, state);
  const listed = new Set(folders);
  return { planted, armed: state.items.filter((item) => listed.has(path.dirname(item.path))).length, skipped };
}

/**
 * Plant the canaries that are missing from the record. A file that already
 * exists under a canary name but is not in the record is left alone and not
 * adopted: Athena overwrites nothing.
 */
export async function plantCanaries(stateFile: string, folders: string[], now = new Date()): Promise<{ planted: number; armed: number; skipped: string[] }> {
  return withLock(stateFile, () => plant(stateFile, folders, now));
}

/** The bytes of a canary, or null when what sits under its name is not a small regular file. Links are not followed. */
async function readCanary(file: string): Promise<Buffer | null> {
  try {
    const entry = await lstat(file);
    return entry.isFile() && entry.size <= MAX_CANARY_BYTES ? await readFile(file) : null;
  } catch {
    return null;
  }
}

/**
 * Look at every recorded canary. A folder that cannot be reached at all is reported, not counted as a trip.
 *
 * The reading takes no lock, so a reset or a planting can run while it looks at the files. Those
 * always change the record before they touch a file. A trip is therefore believed only if the
 * record still reads as it did when the reading began; otherwise the reading is taken again.
 */
export async function checkCanaries(stateFile: string, folders?: string[]): Promise<CanaryReading> {
  let reading = await readOnce(stateFile, folders);
  for (let attempt = 0; attempt < 3 && reading.result.tripped.length; attempt += 1) {
    const now = await readRecord(stateFile, false, folders);
    if (now.raw === reading.raw && now.health === reading.result.record) break;
    reading = await readOnce(stateFile, folders);
  }
  return reading.result;
}

async function readOnce(stateFile: string, folders?: string[]): Promise<{ result: CanaryReading; raw: string | null }> {
  const { state, health, raw, stale } = await readRecord(stateFile, false, folders);
  const tripped: Trip[] = [];
  const unreachable: string[] = [];
  let away = 0;
  if (health === "damaged") tripped.push({ path: stateFile, how: "changed", record: true, was: sha256(Buffer.from(raw ?? "")).slice(0, 12) });
  if (health === "missing") {
    // Nothing is recorded to name the state by, so the own folder's listing stands in: a reset changes it.
    const own = await readdir(ownFolder(stateFile)).catch(() => [] as string[]);
    tripped.push({ path: stateFile, how: "missing", record: true, was: sha256(Buffer.from(own.sort().join("\n"))).slice(0, 12) });
  }
  for (const item of state.items) {
    const folder = path.dirname(item.path);
    const folderThere = await lstat(folder).then(
      (entry) => entry.isDirectory(),
      () => false,
    );
    if (!folderThere) {
      if (!unreachable.includes(folder)) unreachable.push(folder);
      away += 1;
      continue;
    }
    const data = await readCanary(item.path);
    if (data == null) {
      // Encrypting tools usually write "name.something" and remove the original.
      const base = path.basename(item.path);
      const siblings = await readdir(folder).catch(() => [] as string[]);
      // A file a reset moved aside (".kept-") is Athena's own doing, not a rename by something else.
      tripped.push({ path: item.path, how: siblings.some((name) => name !== base && name.startsWith(base) && !name.includes(".kept-")) ? "renamed" : "missing", was: item.sha256.slice(0, 12) });
    } else if (sha256(data) !== item.sha256) {
      tripped.push({ path: item.path, how: "changed", was: item.sha256.slice(0, 12) });
    }
  }
  return { result: { armed: state.items.length, tripped, unreachable, record: health, away, stale }, raw };
}

/**
 * Forget the current canaries and plant fresh ones. Used after the owner has
 * looked at a trip. An unchanged canary file is removed. A changed one is
 * evidence and is never deleted: in a folder the owner listed it stays where it
 * is; in Athena's own folder it is moved aside under a ".kept-" name, together
 * with any canary-named file the record does not know, so that a full pair can
 * be planted again.
 */
export async function resetCanaries(stateFile: string, folders: string[], now = new Date()): Promise<{ planted: number; armed: number; kept: string[]; skipped: string[] }> {
  return withLock(stateFile, async () => {
    const { state } = await readRecord(stateFile, true);
    // The record is emptied before any file is touched. The watch reads without the lock; if it came in
    // while files were being removed and still found them listed, it would take the reset for a trip.
    await saveCanaries(stateFile, empty());
    const own = folders[0];
    const kept: string[] = [];
    const stamp = now.toISOString().replace(/[-:.]/g, "");
    const setAside = async (file: string) => {
      const aside = `${file}.kept-${stamp}`;
      try {
        await rename(file, aside);
        kept.push(aside);
      } catch {
        kept.push(file);
      }
    };
    for (const item of state.items) {
      if (!(await lstat(item.path).catch(() => null))) continue; // already gone
      const data = await readCanary(item.path);
      if (data != null && sha256(data) === item.sha256) await unlink(item.path).catch(() => undefined);
      else if (path.dirname(item.path) === own) await setAside(item.path);
      else kept.push(item.path);
    }
    // In Athena's own folder, a canary name the record does not know cannot be checked and blocks a fresh one.
    for (const name of CANARY_NAMES) {
      const file = path.join(own, name);
      if (await lstat(file).catch(() => null)) await setAside(file);
    }
    // In a listed folder a changed file keeps its name, so a fresh canary cannot be planted over it; that is reported as skipped.
    const result = await plant(stateFile, folders, now);
    return { planted: result.planted, armed: result.armed, kept, skipped: result.skipped };
  });
}

export type Unwatched = { folder: string; why: "missing" | "link" | "not-a-folder" | "occupied" | "unwritable" | "partial" };

/**
 * Listed folders that hold no canary the record knows, and why. A folder is not watched because it
 * is in the list: a typing mistake, a drive that is not mounted, a link (Athena does not follow
 * links), or canary names already taken by files it did not record all leave it without one.
 * Reported so the check never calls an unwatched folder fine.
 */
export async function unwatchedFolders(stateFile: string, folders: string[]): Promise<Unwatched[]> {
  const { state, health } = await readRecord(stateFile, false, folders);
  if (health === "damaged" || health === "missing") return [];
  const watched = new Map<string, number>();
  for (const item of state.items) watched.set(path.dirname(item.path), (watched.get(path.dirname(item.path)) ?? 0) + 1);
  const out: Unwatched[] = [];
  for (const folder of folders.slice(1)) {
    const count = watched.get(folder) ?? 0;
    if (count >= CANARY_NAMES.length) continue;
    if (count > 0) {
      out.push({ folder, why: "partial" });
      continue;
    }
    const entry = await lstat(folder).catch(() => null);
    if (!entry) out.push({ folder, why: "missing" });
    else if (entry.isSymbolicLink()) out.push({ folder, why: "link" });
    else if (!entry.isDirectory()) out.push({ folder, why: "not-a-folder" });
    else {
      const names = await readdir(folder).catch(() => [] as string[]);
      out.push({ folder, why: names.some((name) => CANARY_NAMES.includes(name)) ? "occupied" : "unwritable" });
    }
  }
  return out;
}

const UNWATCHED_WHY: Record<Unwatched["why"], string> = {
  missing: "这个文件夹不存在（路径写错了，或者盘没接上）",
  link: "这是一个链接，Athena 不跟着链接走，请写它指向的真实路径",
  "not-a-folder": "这不是文件夹",
  occupied: "那里已经有同名的文件，Athena 不覆盖也不认领；确认不需要就移走",
  unwritable: "写不进去",
  partial: "只放下了一个，另一个名字已经被别的文件占着",
};

/** One line per folder that is listed but not watched, for the check and for the terminal. */
export function describeUnwatched(unwatched: Unwatched[]): string[] {
  return unwatched.map((item) => `${item.folder}：${UNWATCHED_WHY[item.why]}`);
}

const HOW: Record<Trip["how"], string> = { changed: "被改写了", missing: "不见了", renamed: "被改名了" };

/** A folder name as it may be shown: the last part of the path, without line breaks or control characters, and not long. */
export function showFolder(folder: string): string {
  const name = (path.basename(folder) || folder).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").trim();
  return name.length > 40 ? `${name.slice(0, 40)}…` : name;
}

/**
 * The tripped canaries by folder, the owner's listed folders before Athena's own. `own` is Athena's
 * own canary folder, which is shown by what it is and not by its name.
 */
function byFolder(tripped: Trip[], own: string | null): { name: string; how: string }[] {
  const groups = new Map<string, Trip[]>();
  for (const trip of tripped) groups.set(path.dirname(trip.path), [...(groups.get(path.dirname(trip.path)) ?? []), trip]);
  const ordered = [...groups.entries()].sort(([a], [b]) => Number(a === own) - Number(b === own));
  return ordered.map(([folder, trips]) => {
    const kinds = (["changed", "missing", "renamed"] as const).filter((how) => trips.some((trip) => trip.how === how));
    return { name: folder === own ? "Athena 自己的状态目录" : `「${showFolder(folder)}」文件夹`, how: kinds.map((how) => `${trips.filter((trip) => trip.how === how).length} 个${HOW[how]}`).join("、") };
  });
}

/** The folders a set of trips lies in, as the owner listed them (Athena's own folder left out). At most three names. */
export function tripFolders(tripped: Trip[], own: string | null): string[] {
  return [...new Set(tripped.filter((trip) => !trip.record && path.dirname(trip.path) !== own).map((trip) => showFolder(path.dirname(trip.path))))].slice(0, 3);
}

/**
 * The owner-facing fact for a trip: every folder that holds a tripped canary is named, with how many
 * and what happened to them. `earlier` is how many other tripped canaries were already reported.
 */
export function describeTrips(tripped: Trip[], options: { own?: string | null; earlier?: number } = {}): string {
  const first = tripped[0];
  if (first.record) {
    return `诱饵文件的清单${first.how === "missing" ? "不见了，或者被清空了" : "被改写了"}。清单和 Athena 自己的那对诱饵文件放在同一个文件夹里，成批改写文件的程序会连它一起碰到。先别关机，看看放重要文件的文件夹里有没有文件被改了后缀或打不开；如果是你自己清理过 Athena 的状态目录，运行 npm run basics -- canary reset。Athena 没有删除或隔离任何文件。`;
  }
  const files = tripped.filter((trip) => !trip.record);
  const places = byFolder(files, options.own ?? null);
  const where = places.map((place) => `${place.name}里 ${place.how}`).join("；");
  const total = options.earlier ? `连同之前报过的，现在一共 ${files.length + options.earlier} 个诱饵文件被动过。` : "";
  return `诱饵文件被动了：${where}。${total}成批改写文件的程序最先碰到的就是它们。先别关机，看看${places.length > 1 ? "这些文件夹" : "这个文件夹"}里别的文件是不是也被改了后缀或打不开；如果是你自己整理文件时动的，运行 npm run basics -- canary reset。Athena 没有删除或隔离任何文件。`;
}

/** A stable name for one tripped canary: the place, what happened, and which planting it was. */
export function tripKey(trip: Trip): string {
  return `canary:${createHash("sha256").update(`${trip.path}|${trip.how}|${trip.was ?? ""}`).digest("hex").slice(0, 16)}`;
}

/** A stable name for a set of trips. */
export function tripSignature(tripped: Trip[]): string {
  return `canary:${createHash("sha256").update(tripped.map((item) => `${item.path}|${item.how}|${item.was ?? ""}`).sort().join("\n")).digest("hex").slice(0, 16)}`;
}

/**
 * A trip becomes a breaker decision like any other local reading: the existing
 * "isolate" action on the ledger and a pause of outbound model calls. No file
 * is touched and no rule is written.
 *
 * `fresh` narrows the decision to the trips that were not reported before. A trip is claimed one
 * canary at a time: when another folder is hit later, that folder is what is announced, and when a
 * tripped folder goes out of reach nothing is announced again.
 */
export function canaryDecision(reading: CanaryReading | null, fresh?: Trip[], own: string | null = null): BreakerDecision | null {
  const tripped = fresh ?? reading?.tripped ?? [];
  if (!reading || !tripped.length) return null;
  return {
    kind: "canary",
    slug: "ransom-shell",
    policy: "tool_burst",
    seen: "诱饵文件被改写、删除或改名",
    fact: describeTrips(tripped, { own, earlier: reading.tripped.length - tripped.length }),
    subject: path.basename(tripped[0].path),
    blockIp: null,
    signature: tripSignature(tripped),
  };
}
