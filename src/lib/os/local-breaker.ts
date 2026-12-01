import { execFile } from "child_process";
import { createHash } from "crypto";
import { lstat, mkdir, open, readFile, readdir, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import type { PolicyClass } from "@/lib/os/constitution";

/** Local reading of this PC only. Counts and names, never event text. */
export type BreakerReading = {
  failed: number;
  tasks: string[];
  starts: string[];
  users: string[];
  sources: { ip: string; count: number }[];
  log: "ok" | "ntlm" | "denied" | "skip";
  tasksOk: boolean;
  startsOk: boolean;
  usersOk: boolean;
};

export type BreakerDecision = {
  kind: "user" | "task" | "start" | "logon" | "canary" | "door";
  slug: "moving-target" | "vendor-breaker" | "passkey-factory" | "ransom-shell" | "antibody-plane" | "phish-antibody";
  policy: PolicyClass;
  seen: string;
  fact: string;
  subject: string;
  blockIp: string | null;
  signature: string;
  /** A sign at the door that was only counted: the decoy pages and the refusal were switched off at the time. */
  counted?: boolean;
};

const FAIL_MIN = 8;
const seenAt = new Map<string, number>();
let holdUntil = 0;

const READ_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$failed = 0
$log = 'ok'
$sources = @{}
$raw = & wevtutil.exe qe Security /q:"*[System[(EventID=4625) and TimeCreated[timediff(@SystemTime) <= 60000]]]" /c:40 /rd:true /f:xml 2>$null
$wevCode = $LASTEXITCODE
if ($wevCode -ne 0) {
  $log = 'denied'
  $listed = Get-WinEvent -ListLog 'Microsoft-Windows-NTLM/Operational' -ErrorAction SilentlyContinue
  if ($listed) {
    $log = 'ntlm'
    $start = (Get-Date).AddMinutes(-1)
    $ev = @(Get-WinEvent -FilterHashtable @{ LogName='Microsoft-Windows-NTLM/Operational'; Id=4022; StartTime=$start } -ErrorAction SilentlyContinue)
    foreach ($e in $ev) {
      $msg = [string]$e.Message
      if ($msg -match 'STATUS_SUCCESS' -or $msg -match 'Status:\s*0x0\b') { continue }
      $failed++
      if ($msg -match 'Client IP:\s*([0-9]{1,3}(?:\.[0-9]{1,3}){3})') {
        $ip = $Matches[1]
        if ($sources.ContainsKey($ip)) { $sources[$ip]++ } else { $sources[$ip] = 1 }
      }
    }
  }
} elseif ($raw) {
  $text = ($raw | Out-String)
  $failed = [regex]::Matches($text, '<EventID[^>]*>4625</EventID>').Count
  foreach ($m in [regex]::Matches($text, '<Data Name="IpAddress">([^<]*)</Data>')) {
    $ip = $m.Groups[1].Value.Trim()
    if ($ip -and $ip -ne '-') {
      if ($sources.ContainsKey($ip)) { $sources[$ip]++ } else { $sources[$ip] = 1 }
    }
  }
}
$tasksOk = $true
$tasks = @()
try {
  foreach ($t in @(Get-ScheduledTask -ErrorAction Stop | Where-Object { $_.TaskPath -notlike '\Microsoft*' })) {
    $path = ([string]$t.TaskPath -replace '\\','/').Trim('/')
    $name = [string]$t.TaskName
    if (-not $name) { continue }
    if ($path) { $tasks += "$path/$name" } else { $tasks += $name }
  }
} catch { $tasksOk = $false }
$since = (Get-Date).AddHours(-3)
$startsOk = $true
$starts = @()
try {
  $startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
  foreach ($f in @(Get-ChildItem -LiteralPath $startup -Force -ErrorAction Stop)) {
    $leaf = [string]$f.Name
    if (-not $leaf) { continue }
    if ($leaf -match '^(?i)(desktop\.ini|thumbs\.db|ehthumbs\.db)$') { continue }
    if ($f.CreationTime -lt $since) { continue }
    if ($f.Extension -notmatch '^(?i)\.(lnk|exe|bat|cmd|vbs|js|ps1|com|scr|url)$') { continue }
    $starts += $leaf
  }
} catch { $startsOk = $false }
$me = $env:USERNAME
$usersOk = $true
$users = @()
try {
  foreach ($u in @(Get-LocalUser -ErrorAction Stop)) {
    if ($u.Name -eq $me) { continue }
    if ($u.Name -in @('Guest','DefaultAccount','WDAGUtilityAccount','Administrator')) { continue }
    if (-not $u.PasswordLastSet -or $u.PasswordLastSet -lt $since) { continue }
    $stamp = [string]$u.PasswordLastSet.ToUniversalTime().Ticks
    $users += ("{0}|{1}" -f $u.Name, $stamp)
  }
} catch { $usersOk = $false }
$list = @()
foreach ($k in $sources.Keys) { $list += @{ ip = [string]$k; count = [int]$sources[$k] } }
Write-Output 'ATHENA_BREAKER_JSON'
@{ failed = [int]$failed; tasks = @($tasks); starts = @($starts); users = @($users); sources = @($list); log = $log; tasksOk = [bool]$tasksOk; startsOk = [bool]$startsOk; usersOk = [bool]$usersOk } | ConvertTo-Json -Compress -Depth 4
`;

function runPowerShell(script: string, extra?: Record<string, string>): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        timeout: 12000,
        windowsHide: true,
        maxBuffer: 400_000,
        env: { ...process.env, ...extra },
      },
      (_error, stdout) => resolve(String(stdout ?? "")),
    );
  });
}

function asList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value == null || value === "") return [];
  return [value];
}

function cleanName(value: unknown): string | null {
  const text = String(value ?? "")
    .replace(/[\r\n\t]/g, " ")
    .trim();
  if (!text || text.length > 80) return null;
  if (/[<>"'`$\\]/.test(text)) return null;
  return text;
}

function cleanStart(value: unknown): string | null {
  const name = cleanName(value);
  if (!name || /^(desktop\.ini|thumbs\.db|ehthumbs\.db)$/i.test(name)) return null;
  if (!/\.(lnk|exe|bat|cmd|vbs|js|ps1|com|scr|url)$/i.test(name)) return null;
  return name;
}

function parseReading(text: string): BreakerReading {
  const empty: BreakerReading = {
    failed: 0,
    tasks: [],
    starts: [],
    users: [],
    sources: [],
    log: "denied",
    tasksOk: false,
    startsOk: false,
    usersOk: false,
  };
  const marker = text.lastIndexOf("ATHENA_BREAKER_JSON");
  const slice = marker >= 0 ? text.slice(marker) : text;
  const start = slice.indexOf("{");
  const end = slice.lastIndexOf("}");
  if (start < 0 || end <= start) return empty;
  try {
    const json = JSON.parse(slice.slice(start, end + 1)) as {
      failed?: unknown;
      tasks?: unknown;
      starts?: unknown;
      users?: unknown;
      sources?: unknown;
      log?: unknown;
      tasksOk?: unknown;
      startsOk?: unknown;
      usersOk?: unknown;
    };
    const sources = asList(json.sources)
      .map((item) => {
        const row = item as { ip?: unknown; count?: unknown };
        const ip = String(row?.ip ?? "").trim();
        const count = Number(row?.count ?? 0);
        if (!ip || !Number.isFinite(count)) return null;
        return { ip, count: Math.max(0, Math.floor(count)) };
      })
      .filter((item): item is { ip: string; count: number } => item !== null)
      .slice(0, 8);
    const log = json.log === "ok" || json.log === "ntlm" || json.log === "denied" ? json.log : "denied";
    return {
      failed: Math.max(0, Math.floor(Number(json.failed ?? 0) || 0)),
      tasks: asList(json.tasks).map(cleanName).filter((item): item is string => item !== null),
      starts: asList(json.starts).map(cleanStart).filter((item): item is string => item !== null),
      users: asList(json.users).map(cleanName).filter((item): item is string => item !== null),
      sources,
      log,
      tasksOk: json.tasksOk === true,
      startsOk: json.startsOk === true,
      usersOk: json.usersOk === true,
    };
  } catch {
    return empty;
  }
}

export function isPublicSprayIp(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  if (parts.some((part) => part.length === 0 || part.length > 3 || !/^\d+$/.test(part))) return false;
  const nums = parts.map((part) => Number(part));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a >= 224) return false;
  return true;
}

export function publicSprayIp(sources: { ip: string; count: number }[], min = FAIL_MIN): string | null {
  const hit = sources
    .filter((source) => source.count >= min && isPublicSprayIp(source.ip))
    .sort((a, b) => b.count - a.count)[0];
  return hit?.ip ?? null;
}

/**
 * Every finding in one reading, in the order they are acted on: each changed credential, each new
 * task, each new start item, then a burst of failed sign-ins. A reading used to yield only the
 * first of all, and then only the first of each kind, so a finding that stayed in view for hours
 * kept the ones behind it from ever being reached.
 */
export function decideBreakers(reading: BreakerReading): BreakerDecision[] {
  const found: BreakerDecision[] = [];
  for (const token of reading.users) {
    const user = token.split("|")[0];
    if (!user) continue;
    const sshKey = user.startsWith("ssh-key:");
    found.push({
      kind: "user",
      slug: "moving-target",
      policy: "cadence_regular",
      seen: "委托身份上出现新的凭据或角色",
      fact: sshKey
        ? `账户 ${user.slice(8)} 的 SSH 授权公钥在三小时内被改过。文件还在，没有删除。`
        : `本地账户 ${user} 的凭据变过。账户还在，没有删除。`,
      subject: token,
      blockIp: null,
      signature: `user:${token}`,
    });
  }
  for (const task of reading.tasks) {
    found.push({
      kind: "task",
      slug: "vendor-breaker",
      policy: "vendor_degraded",
      seen: "已授权的委托应用在没有人登录时被使用",
      fact: `新的计划任务 ${task} 已记下。任务还在，没有删除。`,
      subject: task,
      blockIp: null,
      signature: `task:${task}`,
    });
  }
  for (const start of reading.starts ?? []) {
    found.push({
      kind: "start",
      slug: "vendor-breaker",
      policy: "vendor_degraded",
      seen: "已授权的委托应用在没有人登录时被使用",
      fact: `新的启动项 ${start} 已记下。文件还在，没有删除。`,
      subject: start,
      blockIp: null,
      signature: `start:${start}`,
    });
  }
  if (reading.failed >= FAIL_MIN) {
    const blockIp = publicSprayIp(reading.sources);
    found.push({
      kind: "logon",
      slug: "passkey-factory",
      policy: "cadence_regular",
      seen: "登录失败在短时间里堆高",
      fact: blockIp
        ? `最近一分钟本机失败登录 ${reading.failed} 次，其中一个公网来源达到切断线。`
        : `最近一分钟本机失败登录 ${reading.failed} 次。来源不是可切断的公网地址，没有写防火墙规则。`,
      subject: blockIp ?? "volume",
      blockIp,
      signature: `logon:${blockIp ?? "volume"}`,
    });
  }
  return found;
}

/** The first finding of a reading, or none. */
export function decideBreaker(reading: BreakerReading): BreakerDecision | null {
  return decideBreakers(reading)[0] ?? null;
}

/**
 * The first finding that has not been announced yet, in the order given. A finding that was already
 * announced does not hide the ones after it: a canary that stays tripped for hours must not keep a
 * new account or a burst of failed sign-ins from being heard.
 */
export async function firstUnclaimed(decisions: BreakerDecision[], claim: (signature: string) => Promise<boolean> = claimBreaker): Promise<BreakerDecision | null> {
  for (const decision of decisions) if (await claim(decision.signature)) return decision;
  return null;
}

/** How long an announced finding stays on record after its quiet period, so a waiting notice can still be checked against it. */
const KEEP_ANNOUNCED_MS = 7 * 24 * 60 * 60 * 1000;

/** The signatures of the findings announced in the last week. Read only. */
export async function seenSignatures(now = Date.now()): Promise<string[]> {
  return (await readSeen(path.join(path.dirname(baselinePath()), "breaker-seen.json"), now)).map((row) => row.sig);
}

/**
 * How long a finding stays quiet once it was announced. A burst of sign-ins is short-lived; the rest
 * are not. A sign at the door carries the hour it was seen in, so its name is that one occurrence:
 * it is said once and stays said for as long as the door's record can still show it (fourteen days),
 * and a sign in another hour is another finding.
 */
const quietFor = (signature: string) => {
  const name = signature.replace(/^told:/, "");
  if (name.startsWith("logon:")) return 30 * 60 * 1000;
  if (name.startsWith("door:")) return 15 * 24 * 60 * 60 * 1000;
  return 12 * 60 * 60 * 1000;
};

type SeenRow = { sig: string; until: number };

async function readSeen(file: string, now: number): Promise<SeenRow[]> {
  try {
    const json = JSON.parse(await readFile(file, "utf8")) as { rows?: { sig?: unknown; until?: unknown }[] };
    return Array.isArray(json.rows)
      ? json.rows.filter((row): row is SeenRow => typeof row?.sig === "string" && row.sig.length < 180 && typeof row.until === "number" && row.until > now - KEEP_ANNOUNCED_MS)
      : [];
  } catch {
    return [];
  }
}

/**
 * Take a finding for announcing: true the first time, false while it is still quiet.
 *
 * What is kept in memory is the time the quiet period ends, as the file has it. Keeping the time of
 * the last look instead made every restart begin the quiet period over again.
 */
export async function claimBreaker(signature: string, now = Date.now()): Promise<boolean> {
  if (now < (seenAt.get(signature) ?? 0)) return false;
  const file = path.join(path.dirname(baselinePath()), "breaker-seen.json");
  let rows = await readSeen(file, now);
  // Quiet means the period has not run out. A row past it is kept for a while only as a record of what was announced.
  const quiet = rows.find((row) => row.sig === signature && row.until > now);
  if (quiet) {
    seenAt.set(signature, quiet.until);
    return false;
  }
  const until = now + quietFor(signature);
  rows = rows.filter((row) => row.sig !== signature);
  rows.push({ sig: signature, until });
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ rows }), "utf8");
  seenAt.set(signature, until);
  return true;
}

/**
 * Whether a finding is in its quiet period: it was taken, acted on and said. Read only, nothing is
 * claimed. The reading made under the kill switch asks this, so that what was already handled before
 * the switch was pressed is not said a second time as if it were still waiting.
 */
export async function isQuiet(signature: string, now = Date.now()): Promise<boolean> {
  if (now < (seenAt.get(signature) ?? 0)) return true;
  const rows = await readSeen(path.join(path.dirname(baselinePath()), "breaker-seen.json"), now);
  return rows.some((row) => row.sig === signature && row.until > now);
}

/**
 * Give a claim back: the finding was taken but then not acted on (the kill switch was pressed in
 * between). It stays unannounced, so the reading after the release takes it again.
 */
export async function unclaimBreaker(signature: string, now = Date.now()): Promise<void> {
  seenAt.delete(signature);
  const file = path.join(path.dirname(baselinePath()), "breaker-seen.json");
  const rows = await readSeen(file, now);
  if (!rows.some((row) => row.sig === signature)) return;
  await writeFile(file, JSON.stringify({ rows: rows.filter((row) => row.sig !== signature) }), "utf8").catch(() => undefined);
}

export function holdOutbound(ms: number) {
  holdUntil = Math.max(holdUntil, Date.now() + ms);
}

export function outboundHeld() {
  return Date.now() < holdUntil;
}

/** Where the baseline and rule records live. A per-user state directory, not /tmp, so they survive a reboot. */
function stateRoot() {
  if (process.env.LOCALAPPDATA) return process.env.LOCALAPPDATA;
  if (process.platform === "win32") return os.tmpdir();
  return process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state");
}

/** Athena's own state folder (baseline, breaker records, canary manifest, watch heartbeat). */
export function stateDir() {
  return path.join(stateRoot(), "athena");
}

// ── Linux reading: read-only, unprivileged, counts and names only ──

const AUTH_WINDOW_MS = 60_000;
const CRED_WINDOW_MS = 3 * 60 * 60 * 1000;
const AUTH_TAIL_BYTES = 6 * 1024 * 1024;
const AUTH_LINE = /sshd|sudo|su\[|su:|login|passwd|useradd|usermod|chpasswd|pam_unix/;

function stampOf(token: string): number {
  // "2026-11-12T19:10:02.333869+09:00" (rsyslog) or "2026-11-12T19:10:02+0900" (journalctl short-iso)
  return Date.parse(token.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
}

/**
 * Auth log lines → failed sign-ins in the last minute (with their sources) and
 * credential changes in the last three hours. Text is matched and discarded:
 * only a count, source addresses and account names leave this function.
 */
export function parseAuthLines(
  lines: string[],
  nowMs: number,
  self: string,
): { failed: number; sources: { ip: string; count: number }[]; users: string[]; dated: boolean } {
  let failed = 0;
  let dated = false;
  const sources = new Map<string, number>();
  const users = new Set<string>();
  const bump = (ip: string | undefined) => {
    if (ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) sources.set(ip, (sources.get(ip) ?? 0) + 1);
  };
  for (const line of lines) {
    const head = /^(\S+)\s+\S+\s+([A-Za-z0-9_.\-/]+)(?:\[\d+\])?:\s*(.*)$/.exec(line);
    if (!head) continue;
    const at = stampOf(head[1]);
    if (Number.isNaN(at)) continue;
    dated = true;
    const age = nowMs - at;
    if (age < -5_000 || age > CRED_WINDOW_MS) continue;
    const tag = head[2];
    const message = head[3];
    if (age <= AUTH_WINDOW_MS) {
      const ssh = /^Failed password for (?:invalid user )?\S+ from (\S+)/.exec(message);
      if (tag.startsWith("sshd") && ssh) {
        failed += 1;
        bump(ssh[1]);
      } else if (!tag.startsWith("sshd") && /authentication failure/.test(message)) {
        failed += 1;
        bump(/rhost=(\S+)/.exec(message)?.[1]);
      } else if (/FAILED LOGIN|FAILED su for/.test(message)) {
        failed += 1;
      }
    }
    const stamp = Math.floor(at / 1000);
    const created = /new user: name=([a-z_][a-z0-9_-]*\$?)/.exec(message)?.[1];
    if (created) users.add(`${created}|${stamp}`);
    const changed = /password changed for (\S+)/.exec(message)?.[1];
    if (changed && changed !== self) users.add(`${changed}|${stamp}`);
    const raised = /add '([^']+)' to group '(sudo|wheel|admin)'/.exec(message)?.[1];
    if (raised && raised !== self) users.add(`${raised}|${stamp}`);
  }
  return {
    failed,
    sources: [...sources.entries()].map(([ip, count]) => ({ ip, count })).slice(0, 8),
    users: [...users],
    dated,
  };
}

function safeLeaf(value: string) {
  return (value.split("/").pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 24) || "entry";
}

/**
 * A crontab → one stable name per distinct command: `cron:<program>#<hash>`.
 * The schedule is ignored, so retiming a job is not a new task, and the
 * command line itself (which can carry secrets) is never kept or shown.
 */
export function parseCrontab(text: string): string[] {
  const names = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || /^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(line)) continue;
    const fields = line.split(/\s+/);
    const command = (line.startsWith("@") ? fields.slice(1) : fields.slice(5)).join(" ");
    if (!command) continue;
    const digest = createHash("sha1").update(command).digest("hex").slice(0, 8);
    names.add(`cron:${safeLeaf(command.split(/\s+/)[0])}#${digest}`);
  }
  return [...names];
}

/** `systemctl list-timers --all --no-legend` → timer unit names. */
export function parseTimers(text: string, prefix: string): string[] {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const unit = /([A-Za-z0-9@:_.-]+\.timer)\b/.exec(line)?.[1];
    if (unit) names.add(`${prefix}:${unit.replace(/[^A-Za-z0-9@:_.-]/g, "").slice(0, 60)}`);
  }
  return [...names];
}

function runQuiet(command: string, args: string[], timeoutMs: number): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, maxBuffer: 4_000_000 }, (error, stdout) => {
      resolve({ ok: !error, out: String(stdout ?? "") });
    });
  });
}

async function readAuthLines(): Promise<string[] | null> {
  for (const file of ["/var/log/auth.log", "/var/log/secure"]) {
    try {
      const handle = await open(file, "r");
      try {
        const { size } = await handle.stat();
        const length = Math.min(size, AUTH_TAIL_BYTES);
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, size - length);
        const lines = buffer.toString("utf8").split("\n");
        return (length < size ? lines.slice(1) : lines).filter((line) => AUTH_LINE.test(line));
      } finally {
        await handle.close();
      }
    } catch {
      continue;
    }
  }
  const journal = await runQuiet(
    "journalctl",
    ["-q", "--no-pager", "-o", "short-iso", "--since", "-3 hours", "-t", "sshd", "-t", "sshd-session", "-t", "sudo", "-t", "su", "-t", "login", "-t", "passwd", "-t", "useradd", "-t", "usermod", "-t", "chpasswd"],
    8000,
  );
  return journal.ok ? journal.out.split("\n") : null;
}

async function recentEntries(dir: string, pattern: RegExp, sinceMs: number): Promise<string[] | null> {
  try {
    const found: string[] = [];
    for (const name of await readdir(dir)) {
      if (!pattern.test(name)) continue;
      const info = await lstat(path.join(dir, name)).catch(() => null);
      if (info && info.ctimeMs >= sinceMs) found.push(name);
    }
    return found;
  } catch {
    return null;
  }
}

async function readLinuxBreaker(): Promise<BreakerReading> {
  const now = Date.now();
  const self = os.userInfo().username;
  const home = os.homedir();

  const authLines = await readAuthLines();
  const auth = authLines ? parseAuthLines(authLines, now, self) : null;

  const tasks = new Set<string>();
  let tasksOk = false;
  const crontab = await runQuiet("crontab", ["-l"], 5000);
  if (crontab.ok) tasksOk = true;
  parseCrontab(crontab.out).forEach((name) => tasks.add(name));
  try {
    (await readdir("/etc/cron.d")).forEach((name) => tasks.add(`cron.d:${safeLeaf(name)}`));
    tasksOk = true;
  } catch {
    // /etc/cron.d is optional
  }
  for (const [args, prefix] of [
    [["list-timers", "--all", "--no-legend", "--no-pager"], "timer"],
    [["--user", "list-timers", "--all", "--no-legend", "--no-pager"], "user-timer"],
  ] as const) {
    const timers = await runQuiet("systemctl", [...args], 6000);
    if (timers.ok) {
      tasksOk = true;
      parseTimers(timers.out, prefix).forEach((name) => tasks.add(name));
    }
  }

  const since = now - CRED_WINDOW_MS;
  const startDirs: [string, RegExp][] = [
    [path.join(home, ".config", "autostart"), /\.desktop$/],
    [path.join(home, ".config", "systemd", "user"), /\.(service|timer)$/],
    ["/etc/systemd/system", /\.(service|timer)$/],
  ];
  const starts: string[] = [];
  let startsOk = false;
  for (const [dir, pattern] of startDirs) {
    const found = await recentEntries(dir, pattern, since);
    if (found) {
      startsOk = true;
      starts.push(...found);
    }
  }

  const users = new Set<string>(auth?.users ?? []);
  let usersOk = Boolean(auth?.dated);
  try {
    const keys = await lstat(path.join(home, ".ssh", "authorized_keys"));
    usersOk = true;
    if (keys.mtimeMs >= since) users.add(`ssh-key:${self}|${Math.floor(keys.mtimeMs / 1000)}`);
  } catch {
    // no authorized_keys file is an ordinary state
  }

  return {
    failed: auth?.failed ?? 0,
    tasks: [...tasks].map(cleanName).filter((item): item is string => item !== null),
    starts: starts.map(cleanName).filter((item): item is string => item !== null),
    users: [...users].map(cleanName).filter((item): item is string => item !== null),
    sources: auth?.sources ?? [],
    log: auth?.dated ? "ok" : "denied",
    tasksOk,
    startsOk,
    usersOk,
  };
}

export function readLocalBreaker(): Promise<BreakerReading> {
  if (process.platform === "linux") return readLinuxBreaker();
  if (process.platform !== "win32") {
    return Promise.resolve({
      failed: 0,
      tasks: [],
      starts: [],
      users: [],
      sources: [],
      log: "skip",
      tasksOk: false,
      startsOk: false,
      usersOk: false,
    });
  }
  return runPowerShell(READ_SCRIPT).then(parseReading);
}

const taskBase = { ready: false, names: new Set<string>() };

function baselinePath() {
  const root = stateRoot();
  return path.join(root, "athena", "breaker-baseline.json");
}

async function loadTaskBaseline() {
  if (taskBase.ready) return;
  try {
    const json = JSON.parse(await readFile(baselinePath(), "utf8")) as { tasks?: unknown };
    const names = Array.isArray(json.tasks) ? json.tasks.filter((item): item is string => typeof item === "string") : [];
    taskBase.names = new Set(names.map((name) => name.toLowerCase()));
    taskBase.ready = true;
  } catch {
    taskBase.ready = false;
  }
}

async function saveTaskBaseline() {
  const file = baselinePath();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ tasks: [...taskBase.names] }), "utf8");
}

/** Existing scheduled tasks are the baseline. Startup files and credential changes are already limited to the last three hours. */
export async function noteBaseline(reading: BreakerReading): Promise<BreakerReading> {
  await loadTaskBaseline();
  if (reading.tasksOk && !taskBase.ready) {
    taskBase.names = new Set(reading.tasks.map((name) => name.toLowerCase()));
    taskBase.ready = true;
    await saveTaskBaseline();
    return { ...reading, tasks: [] };
  }
  return {
    ...reading,
    tasks: taskBase.ready ? reading.tasks.filter((name) => !taskBase.names.has(name.toLowerCase())) : [],
  };
}

export async function rememberBreaker(decision: BreakerDecision) {
  if (decision.kind !== "task") return;
  taskBase.names.add(decision.subject.toLowerCase());
  taskBase.ready = true;
  await saveTaskBaseline();
}

type RuleRecord = { name: string; ip: string; until: number };

function storePath() {
  const root = stateRoot();
  return path.join(root, "athena", "breaker.json");
}

async function loadRules(): Promise<RuleRecord[]> {
  try {
    const json = JSON.parse(await readFile(storePath(), "utf8")) as { rules?: RuleRecord[] };
    return Array.isArray(json.rules) ? json.rules : [];
  } catch {
    return [];
  }
}

async function saveRules(rules: RuleRecord[]) {
  const file = storePath();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ rules }), "utf8");
}

/**
 * Why a block was or was not written. Writing a firewall rule needs an elevated
 * process; on a real Windows 11 machine Athena started by `npm run dev` from an
 * ordinary terminal is not elevated, so "not-admin" is the common answer.
 */
export type BlockResult = "blocked" | "not-admin" | "failed" | "skipped";

export async function blockPublicSource(ip: string): Promise<BlockResult> {
  if (process.platform !== "win32" || !isPublicSprayIp(ip)) return "skipped";
  const name = `Athena-Breaker-${ip.split(".").join("-")}`;
  if (!/^Athena-Breaker-\d{1,3}-\d{1,3}-\d{1,3}-\d{1,3}$/.test(name)) return "skipped";
  const script = String.raw`
$ip = $env:ATHENA_IP
$name = $env:ATHENA_RULE
if ($ip -notmatch '^(\d{1,3}\.){3}\d{1,3}$') { exit 2 }
if ($name -notmatch '^Athena-Breaker-\d{1,3}-\d{1,3}-\d{1,3}-\d{1,3}$') { exit 2 }
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { 'not-admin'; exit 0 }
$have = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
if (-not $have) { New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Block -RemoteAddress $ip -Profile Any | Out-Null }
if (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue) { 'ok' }
`;
  const out = await runPowerShell(script, { ATHENA_IP: ip, ATHENA_RULE: name });
  if (out.includes("not-admin")) return "not-admin";
  if (!out.includes("ok")) return "failed";
  const rules = (await loadRules()).filter((rule) => rule.name !== name);
  rules.push({ name, ip, until: Date.now() + 30 * 60 * 1000 });
  await saveRules(rules);
  return "blocked";
}

export async function expireBreakerRules() {
  if (process.platform !== "win32") return;
  const now = Date.now();
  const rules = await loadRules();
  const due = rules.filter((rule) => rule.until <= now);
  if (!due.length) return;
  for (const rule of due) {
    if (!/^Athena-Breaker-\d{1,3}-\d{1,3}-\d{1,3}-\d{1,3}$/.test(rule.name)) continue;
    const script = String.raw`
$name = $env:ATHENA_RULE
if ($name -match '^Athena-Breaker-\d{1,3}-\d{1,3}-\d{1,3}-\d{1,3}$') {
  Remove-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
}
`;
    await runPowerShell(script, { ATHENA_RULE: rule.name });
  }
  await saveRules(rules.filter((rule) => rule.until > now));
}
