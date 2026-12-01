import { execFile } from "child_process";

export type HostSense = {
  consented: boolean;
  capturedAt: string;
  platform: string;
  hostname: string;
  processCount: number | null;
  listenCount: number | null;
  /** Sockets listening on every interface. Set where the full list is known (Linux); the list below is capped. */
  publicListenCount?: number;
  listeners: { port: number; local: string }[];
  memoryUsedPercent: number | null;
  diskFreeGb: number | null;
  meetingApps: string[];
  nodePresent: boolean;
  note: string;
};

const EMPTY: HostSense = {
  consented: false,
  capturedAt: new Date().toISOString(),
  platform: process.platform,
  hostname: "",
  processCount: null,
  listenCount: null,
  listeners: [],
  memoryUsedPercent: null,
  diskFreeGb: null,
  meetingApps: [],
  nodePresent: false,
  note: "未授权。Athena 不会在你按「看这台电脑」之前读取本机端口或进程名。",
};

function run(command: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 200_000 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout ?? ""));
    });
  });
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("[");
    const end = trimmed.lastIndexOf("]");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    return null;
  }
}

export async function senseHost(consented: boolean): Promise<HostSense> {
  if (!consented) return { ...EMPTY, capturedAt: new Date().toISOString() };

  const base: HostSense = {
    ...EMPTY,
    consented: true,
    capturedAt: new Date().toISOString(),
    hostname: "local",
    note: "只读进程数、监听端口、内存占用和 C 盘剩余空间。不读剪贴板、键盘、摄像头、磁盘文件或命令行参数。",
  };

  if (process.platform === "linux") return senseLinux(base);
  if (process.platform !== "win32") {
    return { ...base, note: `${base.note} 这个系统上还没有本机探测，跳过。` };
  }

  try {
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      "$hn = $env:COMPUTERNAME",
      "$pc = (Get-Process | Measure-Object).Count",
      // Count every listening socket, not just the ones shown: a real machine had 84, and the old capped list reported 16.
      "$all = @(Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort -Unique)",
      "$open = @($all | Where-Object { $_.LocalAddress -in '0.0.0.0','::' })",
      "$listen = @(@($open) + @($all | Where-Object { $_.LocalAddress -notin '0.0.0.0','::' }) | Select-Object -First 24)",
      "$os = Get-CimInstance Win32_OperatingSystem",
      "$mem = if ($os.TotalVisibleMemorySize) { [int](($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) * 100 / $os.TotalVisibleMemorySize) } else { $null }",
      "$disk = Get-CimInstance Win32_LogicalDisk -Filter \"DeviceID='C:'\"",
      "$free = if ($disk) { [math]::Round($disk.FreeSpace/1GB,1) } else { $null }",
      "$apps = @('Zoom','Teams','ms-teams','Slack','Discord')",
      "$meet = @(Get-Process | Where-Object { $apps -contains $_.ProcessName } | Select-Object -ExpandProperty ProcessName -Unique)",
      "$node = [bool](Get-Process -Name node -ErrorAction SilentlyContinue)",
      "@{ hostname=$hn; processCount=$pc; node=$node; meet=$meet; memory=$mem; diskFreeGb=$free; listenTotal=$all.Count; listenOpen=$open.Count; listen=@($listen | ForEach-Object { @{ local=$_.LocalAddress; port=$_.LocalPort } }) } | ConvertTo-Json -Compress",
    ].join("; ");
    const raw = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], 8000);
    const parsed = parseJson(raw) as {
      hostname?: string;
      processCount?: number;
      node?: boolean;
      meet?: string[] | string;
      memory?: number | null;
      diskFreeGb?: number | null;
      listenTotal?: number;
      listenOpen?: number;
      listen?: { local?: string; port?: number }[];
    } | null;
    if (!parsed) return { ...base, note: `${base.note} 本机摘要解析失败，没有写入细节。` };
    const listeners = (parsed.listen ?? [])
      .map((item) => ({ local: String(item.local ?? ""), port: Number(item.port ?? 0) }))
      .filter((item) => item.port > 0 && item.port < 65536)
      .slice(0, 16);
    const meet = Array.isArray(parsed.meet) ? parsed.meet : parsed.meet ? [parsed.meet] : [];
    const total = Number(parsed.listenTotal);
    const open = Number(parsed.listenOpen);
    return {
      ...base,
      hostname: String(parsed.hostname ?? "local").slice(0, 64),
      processCount: Number(parsed.processCount ?? 0),
      listenCount: Number.isInteger(total) && total >= 0 ? total : listeners.length,
      ...(Number.isInteger(open) && open >= 0 ? { publicListenCount: open } : {}),
      listeners,
      meetingApps: meet.map((name) => String(name).slice(0, 32)),
      nodePresent: Boolean(parsed.node),
      memoryUsedPercent: parsed.memory == null || Number.isNaN(Number(parsed.memory)) ? null : Number(parsed.memory),
      diskFreeGb: parsed.diskFreeGb == null || Number.isNaN(Number(parsed.diskFreeGb)) ? null : Number(parsed.diskFreeGb),
    };
  } catch {
    return { ...base, note: `${base.note} 本机探测超时或被拒绝，没有扩大权限。` };
  }
}

const MEETING_APPS = ["zoom", "teams", "ms-teams", "slack", "discord"];

/** `ss -ltnH` output → listening sockets. Only the local address and port are kept. */
export function parseSsListeners(text: string): { port: number; local: string }[] {
  const seen = new Set<string>();
  const out: { port: number; local: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5 || cols[0] !== "LISTEN") continue;
    const at = cols[3].lastIndexOf(":");
    if (at <= 0) continue;
    const port = Number(cols[3].slice(at + 1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    const local = cols[3].slice(0, at).replace(/^\[|\]$/g, "").replace(/%.*$/, "");
    const key = `${local}:${port}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ port, local });
  }
  return out;
}

export function isAllInterfaces(local: string) {
  return local === "0.0.0.0" || local === "::" || local === "*";
}

/**
 * Linux reading. Read-only and unprivileged: /proc for the process count and
 * process names, /proc/meminfo, `ss` for listening sockets, `df` for the root
 * filesystem. No command lines, no file contents, no packet capture.
 */
async function senseLinux(base: HostSense): Promise<HostSense> {
  const { readFile, readdir } = await import("fs/promises");
  const note = "只读进程数、监听端口、内存占用和根分区剩余空间。不读剪贴板、键盘、摄像头、磁盘文件或命令行参数。";
  try {
    const pids = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
    const names = new Set<string>();
    await Promise.all(
      pids.map(async (pid) => {
        try {
          names.add((await readFile(`/proc/${pid}/comm`, "utf8")).trim().toLowerCase());
        } catch {
          // the process ended between the listing and the read
        }
      }),
    );
    const all = parseSsListeners(await run("ss", ["-ltnH"], 6000).catch(() => ""));
    const open = all.filter((item) => isAllInterfaces(item.local));
    const mem = await readFile("/proc/meminfo", "utf8").catch(() => "");
    const total = Number(/^MemTotal:\s+(\d+)/m.exec(mem)?.[1] ?? 0);
    const available = Number(/^MemAvailable:\s+(\d+)/m.exec(mem)?.[1] ?? 0);
    const df = await run("df", ["-Pk", "/"], 6000).catch(() => "");
    const freeKb = Number(df.trim().split(/\r?\n/).pop()?.trim().split(/\s+/)[3] ?? NaN);
    return {
      ...base,
      note,
      hostname: "local",
      processCount: pids.length,
      listenCount: all.length,
      publicListenCount: open.length,
      listeners: [...open, ...all.filter((item) => !isAllInterfaces(item.local))].slice(0, 16),
      meetingApps: MEETING_APPS.filter((app) => names.has(app)),
      nodePresent: names.has("node"),
      memoryUsedPercent: total > 0 ? Math.round(((total - available) * 100) / total) : null,
      diskFreeGb: Number.isFinite(freeKb) ? Math.round((freeKb / 1048576) * 10) / 10 : null,
    };
  } catch {
    return { ...base, note: `${note} 本机探测失败，没有扩大权限。` };
  }
}

export function hostPolicyHint(sense: HostSense): string {
  if (!sense.consented) return "host_unauthorized";
  if (sense.meetingApps.length > 0) return "screen_share_adjacent";
  const publicListen = sense.publicListenCount ?? sense.listeners.filter((item) => isAllInterfaces(item.local)).length;
  if (publicListen >= 8) return "wide_listen";
  return "host_quiet";
}
