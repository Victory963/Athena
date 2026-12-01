import { execFile } from "child_process";
import { readFileSync } from "fs";
import { readlink } from "fs/promises";
import os from "os";
import path from "path";

/**
 * The "back doors and windows" of this machine: every listening socket, who
 * owns it, what kind of entry it is, and how urgent it is to look at.
 *
 * Ranking follows the two axes the Bank of Japan asks financial institutions
 * to use when they pick their priority systems: impact (does it hold important
 * information, does it allow moving on to other systems) times the likelihood
 * of attack (how widely it can be reached). The kinds mirror the places that
 * get patched last because "the public does not use them" or "it is not
 * production": remote access, development servers, data stores, admin consoles.
 *
 * Read-only and local. It lists this machine's own sockets with the process
 * name. It never connects to a port, never probes another machine, and never
 * reads a command line.
 */
export type Listener = { proto: "tcp" | "udp"; port: number; local: string; process: string | null };

export type ExposureKind =
  | "remote-access"
  | "file-share"
  | "data-store"
  | "admin-console"
  | "model-server"
  | "dev-server"
  | "web"
  | "athena"
  | "other";

export type Scope = "all" | "lan" | "loopback";

export type Exposure = Listener & {
  kind: ExposureKind;
  scope: Scope;
  impact: 1 | 2 | 3;
  likelihood: 1 | 2 | 3;
  priority: number;
};

export type ExposureReading = {
  ok: boolean;
  /** False when the UDP sockets could not be listed (the TCP ones were). VPNs listen on UDP, so "no VPN" cannot be said then. */
  udpOk?: boolean;
  platform: string;
  items: Exposure[];
  /** Entries that deserve a look first: priority 6 or more. */
  urgent: Exposure[];
  note: string;
};

export const KIND_LABEL: Record<ExposureKind, string> = {
  "remote-access": "远程接入（SSH、远程桌面、VPN）",
  "file-share": "文件共享",
  "data-store": "数据库或缓存",
  "admin-console": "管理接口",
  "model-server": "模型服务",
  "dev-server": "开发环境",
  web: "网页服务",
  athena: "Athena 自己",
  other: "其他",
};

export const SCOPE_LABEL: Record<Scope, string> = {
  all: "所有网络接口",
  lan: "某个网卡地址",
  loopback: "只有本机",
};

/** Why each kind matters, in the owner's language. Shown next to an urgent entry. */
export const KIND_WHY: Record<ExposureKind, string> = {
  "remote-access": "能直接登录这台机器，也是横向移动的起点",
  "file-share": "能读写这台机器上的文件",
  "data-store": "里面放着数据，常常没有设口令",
  "admin-console": "能控制别的服务",
  "model-server": "别人能用你的模型和算力，也能读到提示词",
  "dev-server": "开发用的服务通常没有登录，也最容易忘记打补丁",
  web: "对外提供页面",
  athena: "Athena 自己的端口",
  other: "用途不明，先确认是谁开的",
};

const IMPACT: Record<ExposureKind, 1 | 2 | 3> = {
  "remote-access": 3,
  "file-share": 3,
  "data-store": 3,
  "admin-console": 3,
  "model-server": 2,
  "dev-server": 2,
  web: 2,
  athena: 2,
  other: 1,
};

const LIKELIHOOD: Record<Scope, 1 | 2 | 3> = { all: 3, lan: 2, loopback: 1 };

const REMOTE_PORTS = new Set([22, 23, 3389, 5900, 5901, 5902, 5903, 5985, 5986, 500, 4500, 1194, 1701, 1723, 51820, 41641]);
const SHARE_PORTS = new Set([21, 139, 445, 873, 2049]);
const DATA_PORTS = new Set([1433, 1521, 3306, 5432, 5984, 6379, 9042, 9200, 11211, 27017, 2379]);
const ADMIN_PORTS = new Set([2375, 2376, 6443, 8443, 9000, 9090, 9229, 9222, 10250]);
const MODEL_PORTS = new Set([11434, 1234, 8188]);
const WEB_PORTS = new Set([80, 443]);
/** UDP is noisy (mDNS, SSDP), so only the well-known VPN ports are listed. */
export const VPN_UDP_PORTS = [500, 4500, 1194, 1701, 51820, 41641];

/** Programs that let someone log in or take the screen from elsewhere. Names as the system shows them (ss cuts them at 15 characters). */
const REMOTE_PROC =
  /^(sshd|dropbear|in\.telnetd|telnetd|in\.rlogind|rlogind|in\.rshd|rshd|xrdp|x11vnc|xvnc|xtigervnc|vncserver|tigervnc|x0vncserver|winvnc|tvnserver|vino-server|krfb|wayvnc|gnome-remote-de|ttyd|gotty|wetty|shellinaboxd|nxd|nxserver|nxnode|mosh-server|guacd|xpra|chrome-remote-d|remoting_host|jupyter|code-server|openvscode-serv|rserver|rstudio-server|tailscaled|zerotier-one|openvpn|wireguard|wg-quick|anydesk|teamviewer|rustdesk|sunshine|parsec|termservice)/i;
const DATA_PROC = /^(postgres|mysqld|mariadbd|redis-server|mongod|memcached|influxd|clickhouse|elasticsearch|etcd)/i;
const DEV_PROC = /^(node|mainthread|pt_main_thread|next-server|vite|webpack|esbuild|bun|deno|python\d?|ruby|php|dotnet|java|uvicorn|gunicorn|flask|rails|cargo|go|air|nodemon|tsx|ts-node|hugo|jekyll|mkdocs)/i;
/** Names that say nothing about the program: the thread name of a runtime, or the interpreter a script runs under. */
const BARE_RUNTIME = /^(mainthread|pt_main_thread|node|python\d?(\.\d+)?|ruby|php|java|dotnet|bun|deno|perl|bash|sh)$/i;
/** Parts of Windows itself that listen on every machine. They are not somebody's remote login, and not a stranger. */
const SYSTEM_PROC = /^(svchost|lsass|wininit|services|spoolsv|system|smss|csrss|winlogon)$/i;
const WEB_PROC = /^(nginx|apache2|httpd|caddy|traefik|haproxy|lighttpd|iisexpress|w3wp)/i;
const MODEL_PROC = /^(ollama|llama-server|llama\.cpp|lmstudio|lm studio|koboldcpp|vllm|text-generation)/i;
// docker-proxy and its like only pass a port on to a container: what answers behind it is not known, so
// they are left to the port number, and otherwise count as "other".
const ADMIN_PROC = /^(dockerd|kubelet|kube-apiserver|portainer|cockpit|webmin|chrome|chromium|msedge)/i;
const SHARE_PROC = /^(smbd|nmbd|vsftpd|proftpd|rsync|nfsd|rpc\.)/i;

/**
 * The addresses of this machine's own loopback interfaces. Not all of them start with 127: WSL puts
 * its name-server stub on 10.255.255.254, which sits on `lo` and cannot be reached from elsewhere.
 */
export function internalAddresses(): Set<string> {
  const found = new Set<string>();
  try {
    for (const list of Object.values(os.networkInterfaces())) for (const item of list ?? []) if (item.internal) found.add(item.address.toLowerCase());
  } catch {
    // no interface list: only the 127 addresses count as loopback
  }
  return found;
}

export function scopeOf(local: string, internal: ReadonlySet<string> = internalAddresses()): Scope {
  // "::ffff:a.b.c.d" is an IPv4 address written the IPv6 way.
  const address = local.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  if (address === "0.0.0.0" || address === "::" || address === "*" || address === "") return "all";
  if (address === "localhost" || address === "::1" || address.startsWith("127.") || internal.has(address)) return "loopback";
  return "lan";
}

/** Remote desktop over VNC listens on 5900 plus the display number. */
const isVncPort = (port: number) => port >= 5900 && port <= 5999 && !DATA_PORTS.has(port);

/** The kind a program's name alone gives, or null when the name says nothing. */
function kindByName(name: string): ExposureKind | null {
  if (REMOTE_PROC.test(name)) return "remote-access";
  if (SHARE_PROC.test(name)) return "file-share";
  if (DATA_PROC.test(name)) return "data-store";
  if (MODEL_PROC.test(name)) return "model-server";
  if (ADMIN_PROC.test(name)) return "admin-console";
  if (WEB_PROC.test(name)) return "web";
  if (DEV_PROC.test(name) && !BARE_RUNTIME.test(name)) return "dev-server";
  return null;
}

/** A part of the operating system that listens on every machine of its kind. */
export function isSystemProcess(name: string | null | undefined): boolean {
  return SYSTEM_PROC.test(name ?? "");
}

/**
 * Two names can be read for a process of this account: the one the system shows (the name the
 * program gave itself) and the file name of what runs it. For a script they differ: "xpra" runs
 * under "python3.12". The first is kept when it says what the program is. The second is used when the
 * first is only a thread name, or when the first says nothing and the second names a known program.
 * A script nobody knows keeps its own name: "myserver" tells the owner more than "python3.12", and
 * an unknown program is treated as unknown, not as a development server.
 */
export function chooseName(shown: string | null, file: string | null): string | null {
  if (!shown) return file;
  if (!file || BARE_RUNTIME.test(shown)) return file ?? shown;
  return kindByName(shown) ? shown : kindByName(file) ? file : shown;
}

/** Classify one listener. Port first (what the socket is for), then the process name. */
export function kindOf(listener: Listener, athenaPort: number | null): ExposureKind {
  const name = listener.process ?? "";
  if (athenaPort && listener.proto === "tcp" && listener.port === athenaPort) return "athena";
  if (REMOTE_PORTS.has(listener.port) || isVncPort(listener.port) || REMOTE_PROC.test(name)) return "remote-access";
  if (SHARE_PORTS.has(listener.port) || SHARE_PROC.test(name)) return "file-share";
  if (DATA_PORTS.has(listener.port) || DATA_PROC.test(name)) return "data-store";
  if (MODEL_PORTS.has(listener.port) || MODEL_PROC.test(name)) return "model-server";
  if (ADMIN_PORTS.has(listener.port) || ADMIN_PROC.test(name)) return "admin-console";
  if (WEB_PORTS.has(listener.port) || WEB_PROC.test(name)) return "web";
  if (DEV_PROC.test(name)) return "dev-server";
  return "other";
}

export function rankExposure(listeners: Listener[], athenaPort: number | null, internal: ReadonlySet<string> = internalAddresses()): Exposure[] {
  const seen = new Set<string>();
  const items: Exposure[] = [];
  for (const listener of listeners) {
    const scope = scopeOf(listener.local, internal);
    const kind = kindOf(listener, athenaPort);
    // The same service on 0.0.0.0 and :: is one entry; two interface addresses are two.
    const key = `${listener.proto}:${listener.port}:${scope === "lan" ? listener.local : scope}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // A socket open beyond this machine that fits none of the kinds may be anything: a moved sshd, a
    // server started with sudo, a program the lists do not know. It is not scored as harmless, whether
    // its owner could be named or not; a name the lists do not know says nothing about what it does.
    // The parts of Windows that listen on every machine are the exception.
    const impact = kind === "other" && scope !== "loopback" && !isSystemProcess(listener.process) ? 2 : IMPACT[kind];
    const likelihood = LIKELIHOOD[scope];
    items.push({ ...listener, kind, scope, impact, likelihood, priority: impact * likelihood });
  }
  return items.sort((a, b) => b.priority - a.priority || a.port - b.port);
}

const cleanProcess = (value: string | null | undefined) => {
  const name = String(value ?? "").replace(/[^A-Za-z0-9._ +()-]/g, "").trim().slice(0, 32);
  return name || null;
};

/** `ss -ltnpH` / `ss -lunpH` → listeners with the owning process name (never its command line). */
export function parseSsProcesses(text: string, proto: "tcp" | "udp"): Listener[] {
  return parseSs(text, proto).map(({ pid: _pid, ...listener }) => listener);
}

/** The same rows with the pid ss prints, used only to look up the program's file name; it is not kept. */
function parseSs(text: string, proto: "tcp" | "udp"): (Listener & { pid: number | null })[] {
  const out: (Listener & { pid: number | null })[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) continue;
    if (proto === "tcp" ? cols[0] !== "LISTEN" : cols[0] !== "UNCONN") continue;
    const at = cols[3].lastIndexOf(":");
    if (at <= 0) continue;
    const port = Number(cols[3].slice(at + 1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    const local = cols[3].slice(0, at).replace(/^\[|\]$/g, "").replace(/%.*$/, "");
    const owner = /users:\(\("([^"]{1,80})",pid=(\d{1,10})/.exec(line) ?? /users:\(\("([^"]{1,80})"/.exec(line);
    out.push({ proto, port, local, process: cleanProcess(owner?.[1]), pid: owner?.[2] ? Number(owner[2]) : null });
  }
  return out;
}

/**
 * The name ss shows is the name of a thread, and that is not always the program: Node 24 calls its
 * main thread "MainThread", so every Node server looked like an unknown program. For a process of
 * this account the file name of the program itself can be read from /proc/<pid>/exe. That is a
 * name, not a command line; a process of another account cannot be read and keeps what ss showed.
 */
async function programName(pid: number | null): Promise<string | null> {
  if (pid == null) return null;
  try {
    return cleanProcess(path.basename(await readlink(`/proc/${pid}/exe`)).replace(/ \(deleted\)$/, ""));
  } catch {
    return null;
  }
}

/** Athena is running inside WSL: what it reads is the Linux side, not Windows. */
export function isWsl(): boolean {
  if (process.platform !== "linux") return false;
  if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) return true;
  try {
    return /microsoft/i.test(readFileSync("/proc/version", "utf8"));
  } catch {
    return false;
  }
}

/**
 * The JSON the Windows reading prints → listeners. Anything malformed is dropped. The list is one
 * line; a warning PowerShell prints after it does not spoil it.
 */
export function parseWindowsListeners(text: string): Listener[] {
  const marker = text.lastIndexOf("ATHENA_EXPOSURE_JSON");
  const after = (marker >= 0 ? text.slice(marker + "ATHENA_EXPOSURE_JSON".length) : text).trim();
  const body = after.split(/\r?\n/).find((line) => /^\s*[[{]/.test(line)) ?? after;
  if (!body) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const out: Listener[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as { proto?: unknown; local?: unknown; port?: unknown; process?: unknown };
    const port = Number(item.port);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    out.push({
      proto: item.proto === "udp" ? "udp" : "tcp",
      port,
      local: String(item.local ?? "").slice(0, 64),
      process: cleanProcess(typeof item.process === "string" ? item.process : null),
    });
  }
  return out;
}

export const WINDOWS_EXPOSURE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$names = @{}
foreach ($p in Get-Process) { $names[[int]$p.Id] = [string]$p.ProcessName }
$rows = @()
foreach ($c in @(Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess -Unique)) {
  $rows += @{ proto = 'tcp'; local = [string]$c.LocalAddress; port = [int]$c.LocalPort; process = [string]$names[[int]$c.OwningProcess] }
}
$vpn = @(500,4500,1194,1701,51820,41641)
foreach ($c in @(Get-NetUDPEndpoint | Where-Object { $vpn -contains $_.LocalPort } | Select-Object LocalAddress,LocalPort,OwningProcess -Unique)) {
  $rows += @{ proto = 'udp'; local = [string]$c.LocalAddress; port = [int]$c.LocalPort; process = [string]$names[[int]$c.OwningProcess] }
}
Write-Output 'ATHENA_EXPOSURE_JSON'
ConvertTo-Json -InputObject @($rows) -Compress -Depth 3
`;

function run(command: string, args: string[], timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 2_000_000 }, (error, stdout) => {
      resolve(error ? null : String(stdout ?? ""));
    });
  });
}

/** Read this machine's own listening sockets. Unprivileged: sockets of other users show without a process name. */
export async function readListeners(): Promise<{ ok: boolean; udpOk?: boolean; listeners: Listener[] }> {
  if (process.platform === "linux") {
    const tcp = await run("ss", ["-ltnpH"], 6000);
    const udp = await run("ss", ["-lunpH"], 6000);
    if (tcp == null) return { ok: false, listeners: [] };
    const vpn = new Set(VPN_UDP_PORTS);
    const rows = [...parseSs(tcp, "tcp"), ...parseSs(udp ?? "", "udp").filter((item) => vpn.has(item.port))];
    const names = new Map<number, string | null>();
    for (const pid of new Set(rows.map((row) => row.pid))) if (pid != null) names.set(pid, await programName(pid));
    return {
      ok: true,
      // A UDP listing that failed is not an empty one.
      udpOk: udp != null,
      listeners: rows.map(({ pid, ...listener }) => ({ ...listener, process: chooseName(listener.process, pid != null ? (names.get(pid) ?? null) : null) })),
    };
  }
  if (process.platform === "win32") {
    const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_EXPOSURE_SCRIPT], 15000);
    if (out == null || !out.includes("ATHENA_EXPOSURE_JSON")) return { ok: false, listeners: [] };
    const listeners = parseWindowsListeners(out);
    // Windows always listens on something. An empty list means the listing itself failed.
    return listeners.length ? { ok: true, udpOk: true, listeners } : { ok: false, listeners: [] };
  }
  return { ok: false, listeners: [] };
}

export async function readExposure(athenaPort: number | null): Promise<ExposureReading> {
  const { ok, udpOk, listeners } = await readListeners();
  if (!ok) {
    return {
      ok: false,
      platform: process.platform,
      items: [],
      urgent: [],
      note: process.platform === "linux" || process.platform === "win32" ? "没能读到监听端口，没有扩大权限。" : "这个系统上还没有端口盘点。",
    };
  }
  const items = rankExposure(listeners, athenaPort);
  return {
    ok: true,
    udpOk: udpOk !== false,
    platform: process.platform,
    items,
    urgent: items.filter((item) => item.priority >= 6),
    note: `只列出这台电脑自己在监听的端口和进程名。不连接任何端口，不探测别的机器，不读命令行。${udpOk === false ? "UDP 端口这次没读到，VPN 那一类入口不在表里。" : ""}`,
  };
}
