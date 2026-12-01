import { execFile } from "child_process";
import { lstat, open, readFile } from "fs/promises";
import { writeAtomic } from "./atomic";

/**
 * Patch backlog of this machine, read without changing anything and without
 * the network: how many updates the local package index already knows are
 * waiting, when the last update was installed, and whether automatic updates
 * are on. "Apply patches" is the first of the basics; the places that get
 * patched last are the ones attackers look for.
 *
 * Linux reads apt's local cache and dpkg's log (Debian and Ubuntu). Windows
 * reads the installed-update history and the update agent's local cache.
 * Nothing is installed, refreshed or downloaded here.
 */
export type PatchReading = {
  source: "apt" | "windows" | "none";
  /** Updates the local index says are waiting. Null when it could not be read. */
  pending: number | null;
  pendingSecurity: number | null;
  lastPatchedAt: string | null;
  daysSincePatch: number | null;
  /** Age of the local package index. An old index makes "0 waiting" meaningless. */
  indexAgeDays: number | null;
  autoUpdate: boolean | null;
  rebootPending: boolean | null;
  /** How long updates have been waiting, counted from the first check that saw them. Null when none wait. */
  pendingDays?: number | null;
  /**
   * What is waiting, by name: the security packages on apt (each with the version installed now),
   * the update ids on Windows. Null when the names could not be read. Used only to time each one
   * from the first check that saw it; never shown.
   */
  waitingNames?: string[] | null;
  note: string;
};

export type Grade = "ok" | "attention" | "action" | "unknown";

/**
 * Days after which an unpatched machine is called out. Monthly vendor cycles set the first line.
 * The two outer lines follow the timelines CISA set for US federal agencies in BOD 26-04
 * (2026-06-10): 14 days for most vulnerabilities known to be exploited, 60 days at the longest.
 */
export const PATCH_ATTENTION_DAYS = 35;
export const PATCH_ACTION_DAYS = 60;
export const PENDING_ACTION_DAYS = 14;
export const INDEX_STALE_DAYS = 14;

/**
 * `apt list --upgradable` → how many packages wait, how many of those come from a security pocket,
 * and those by name. Each name carries the version installed now ("libssl3=3.0.2-0ubuntu1.14"):
 * once the package is upgraded that changes, so a later update of the same package is a new entry
 * with its own clock, while a newer candidate for a package that was never upgraded stays the same
 * entry, because the older fix is still missing.
 */
export function parseAptUpgradable(text: string): { pending: number; security: number; securityNames: string[] } {
  let pending = 0;
  const securityNames: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const from = /\[upgradable from: ([^\]\s]+)\]/.exec(line);
    if (!from) continue;
    pending += 1;
    // "libssl3/jammy-updates,jammy-security 3.0.2 amd64 [upgradable from: …]": the suites follow the slash.
    const [name, suites = ""] = line.slice(0, line.indexOf(" ")).split("/");
    if (/(^|,)[^,]*-security(,|$)/i.test(suites)) securityNames.push(`${name}=${from[1]}`);
  }
  return { pending, security: securityNames.length, securityNames };
}

/**
 * dpkg.log → the time of the last package upgrade. Lines are `YYYY-MM-DD HH:MM:SS upgrade pkg old new`.
 * Installing a new package is not patching: counted, it would hide a gap of months behind "1 day ago".
 */
export function parseDpkgLastChange(text: string): string | null {
  let last: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const hit = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) upgrade /.exec(line);
    if (hit) last = `${hit[1]}T${hit[2]}`;
  }
  return last;
}

/** apt's switch for unattended upgrades. Comments are taken out first, and the last assignment is the one in force. */
export function parseAutoUpgrades(text: string): boolean {
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(?:\/\/|#).*$/gm, "");
  const hits = [...plain.matchAll(/APT::Periodic::Unattended-Upgrade\s+"(\d+)"\s*;/g)];
  return hits.length > 0 && Number(hits[hits.length - 1][1]) > 0;
}

/** The JSON the Windows reading prints. */
export function parseWindowsPatch(text: string): { last: string | null; pending: number | null; reboot: boolean | null; auto: boolean | null; ids: string[] | null } {
  const marker = text.lastIndexOf("ATHENA_PATCH_JSON");
  const empty = { last: null, pending: null, reboot: null, auto: null, ids: null };
  if (marker < 0) return empty;
  try {
    const json = JSON.parse(text.slice(marker + "ATHENA_PATCH_JSON".length).trim()) as { last?: unknown; pending?: unknown; reboot?: unknown; auto?: unknown; ids?: unknown };
    const last = typeof json.last === "string" && !Number.isNaN(Date.parse(json.last)) ? new Date(json.last).toISOString() : null;
    const pending = Number.isInteger(json.pending) && (json.pending as number) >= 0 ? (json.pending as number) : null;
    // The update ids are opaque identifiers the update agent assigns; they are kept only to time each update.
    const listed = json.ids == null ? null : Array.isArray(json.ids) ? json.ids : [json.ids];
    const ids = listed == null || pending == null ? null : listed.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{8,64}$/i.test(id)).slice(0, 400);
    return { last, pending, reboot: typeof json.reboot === "boolean" ? json.reboot : null, auto: typeof json.auto === "boolean" ? json.auto : null, ids: ids && ids.length === pending ? ids : null };
  } catch {
    return empty;
  }
}

export function daysBetween(earlier: string | null, now: number): number | null {
  if (!earlier) return null;
  const at = Date.parse(earlier);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((now - at) / 86_400_000));
}

export function gradePatch(reading: PatchReading): Grade {
  if (reading.source === "none") return "unknown";
  if (reading.pending == null && reading.daysSincePatch == null) return "unknown";
  const days = reading.daysSincePatch;
  if (days != null && days > PATCH_ACTION_DAYS) return "action";
  if ((reading.pendingSecurity ?? 0) > 0 && days != null && days > PATCH_ATTENTION_DAYS) return "action";
  if ((reading.pendingDays ?? 0) > PENDING_ACTION_DAYS) return "action";
  if ((reading.pending ?? 0) > 0 || (days != null && days > PATCH_ATTENTION_DAYS) || reading.rebootPending === true) return "attention";
  // An index nobody refreshed cannot vouch for "nothing is waiting".
  if (reading.indexAgeDays != null && reading.indexAgeDays > INDEX_STALE_DAYS) return "attention";
  if (reading.autoUpdate === false) return "attention";
  // The count of waiting updates could not be read: "nothing is waiting" would be a guess.
  if (reading.pending == null) return "unknown";
  return "ok";
}

/**
 * Remember since when updates have been waiting. The package tools do not say how long an update
 * has been available, so each waiting update is timed from the first check that saw it, and the
 * answer is the age of the oldest one still waiting.
 *
 * `waiting` is the list of what waits, by name (security packages on apt with the version
 * installed now, update ids on Windows). An entry that is no longer in the list was installed or
 * withdrawn and is forgotten; installing something unrelated changes nothing. The number is
 * usually lower than the truth: the check runs only when asked, so an update is first seen some
 * time after it appeared.
 *
 * When the names could not be read, `true` or `false` says only whether anything waits, and one
 * clock runs from the first check that saw something until a check sees nothing. Null: not known.
 * When a machine goes from one way of counting to the other, the start already on record is kept,
 * so a wait the owner was told about does not drop back to zero.
 */
export async function notePending(file: string, waiting: string[] | boolean | null, now = Date.now(), write = true): Promise<number | null> {
  if (waiting == null) return null;
  let stored = "";
  let since: number | null = null;
  let seen: Record<string, number> = {};
  try {
    stored = await readFile(file, "utf8");
    const json = JSON.parse(stored) as { since?: unknown; seen?: unknown };
    if (typeof json.since === "number" && json.since <= now) since = json.since;
    if (json.seen && typeof json.seen === "object") {
      for (const [name, at] of Object.entries(json.seen as Record<string, unknown>)) {
        if (name.length <= 200 && typeof at === "number" && at <= now) seen[name] = at;
      }
    }
  } catch {
    stored = "";
  }
  let oldest: number | null;
  let next: string;
  if (Array.isArray(waiting)) {
    const kept: Record<string, number> = {};
    // Coming from the single clock: what waits now is taken to have waited since that clock started.
    for (const name of waiting.slice(0, 400)) kept[name] = seen[name] ?? since ?? now;
    seen = kept;
    oldest = waiting.length ? Math.min(...Object.values(kept)) : null;
    next = JSON.stringify({ seen: kept });
  } else {
    // Coming from the per-name clocks: the single clock starts where the oldest of them did.
    const starts = Object.values(seen);
    oldest = waiting ? (since ?? (starts.length ? Math.min(...starts) : now)) : null;
    next = JSON.stringify({ since: oldest });
  }
  // Written whenever it differs from what was read, also when nothing waits any more: a start time
  // left behind would be counted against the next update that appears.
  // `write` false: only the answer is wanted (a caller that must leave no trace), and the clocks stay as they were.
  if (write && next !== stored) await writeAtomic(file, next);
  return oldest == null ? null : Math.floor((now - oldest) / 86_400_000);
}

function run(command: string, args: string[], timeoutMs: number, env?: NodeJS.ProcessEnv): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4_000_000, env: env ?? process.env }, (error, stdout) => {
      resolve(error ? null : String(stdout ?? ""));
    });
  });
}

async function tail(file: string, bytes: number): Promise<string> {
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(file, "r");
    const size = (await handle.stat()).size;
    const length = Math.min(size, bytes);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } catch {
    return "";
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

async function mtimeOf(file: string): Promise<number | null> {
  try {
    return (await lstat(file)).mtimeMs;
  } catch {
    return null;
  }
}

async function readApt(now: number): Promise<PatchReading> {
  // LANG=C keeps the "[upgradable from: …]" marker in English whatever the system language is.
  const listed = await run("apt", ["list", "--upgradable"], 20_000, { ...process.env, LANG: "C", LC_ALL: "C" });
  const counts = listed == null ? null : parseAptUpgradable(listed);
  const log = `${await tail("/var/log/dpkg.log.1", 400_000)}\n${await tail("/var/log/dpkg.log", 400_000)}`;
  const last = parseDpkgLastChange(log);
  const stamp = (await mtimeOf("/var/lib/apt/periodic/update-success-stamp")) ?? (await mtimeOf("/var/lib/apt/lists/partial")) ?? (await mtimeOf("/var/cache/apt/pkgcache.bin"));
  const auto = await readFile("/etc/apt/apt.conf.d/20auto-upgrades", "utf8").then(parseAutoUpgrades).catch(() => null);
  const reboot = (await mtimeOf("/var/run/reboot-required")) != null;
  return {
    source: "apt",
    pending: counts?.pending ?? null,
    pendingSecurity: counts?.security ?? null,
    waitingNames: counts?.securityNames ?? null,
    lastPatchedAt: last ? new Date(last).toISOString() : null,
    daysSincePatch: daysBetween(last, now),
    indexAgeDays: stamp == null ? null : Math.max(0, Math.floor((now - stamp) / 86_400_000)),
    autoUpdate: auto,
    rebootPending: reboot,
    note: "读的是 apt 的本机缓存和 dpkg 日志。没有刷新软件源，没有安装任何东西。",
  };
}

export const WINDOWS_PATCH_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$last = $null
$fix = Get-HotFix | Where-Object { $_.InstalledOn } | Sort-Object InstalledOn -Descending | Select-Object -First 1
if ($fix) { $last = $fix.InstalledOn.ToUniversalTime().ToString('o') }
$pending = $null
$ids = $null
try {
  $session = New-Object -ComObject Microsoft.Update.Session
  $searcher = $session.CreateUpdateSearcher()
  $searcher.Online = $false
  $found = $searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'")
  $pending = [int]$found.Updates.Count
  $ids = @($found.Updates | ForEach-Object { [string]$_.Identity.UpdateID })
} catch { $pending = $null; $ids = $null }
$reboot = [bool](Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
$auto = $null
$policy = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -ErrorAction SilentlyContinue
if ($policy -and $null -ne $policy.NoAutoUpdate) { $auto = ([int]$policy.NoAutoUpdate -eq 0) } else { $auto = $true }
Write-Output 'ATHENA_PATCH_JSON'
@{ last = $last; pending = $pending; reboot = $reboot; auto = $auto; ids = $ids } | ConvertTo-Json -Compress
`;

async function readWindows(now: number): Promise<PatchReading> {
  const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_PATCH_SCRIPT], 45_000);
  const parsed = parseWindowsPatch(out ?? "");
  return {
    source: "windows",
    pending: parsed.pending,
    pendingSecurity: null,
    waitingNames: parsed.ids,
    lastPatchedAt: parsed.last,
    daysSincePatch: daysBetween(parsed.last, now),
    indexAgeDays: null,
    autoUpdate: parsed.auto,
    rebootPending: parsed.reboot,
    note: "读的是已安装更新的记录和 Windows 更新的本机缓存。没有联网检查，没有安装任何东西。",
  };
}

export async function readPatch(now = Date.now()): Promise<PatchReading> {
  if (process.platform === "win32") return readWindows(now);
  if (process.platform === "linux" && (await mtimeOf("/var/lib/dpkg/status")) != null) return readApt(now);
  return {
    source: "none",
    pending: null,
    pendingSecurity: null,
    lastPatchedAt: null,
    daysSincePatch: null,
    indexAgeDays: null,
    autoUpdate: null,
    rebootPending: null,
    note: "这个系统上还没有补丁读数（目前支持 Debian/Ubuntu 和 Windows）。",
  };
}
