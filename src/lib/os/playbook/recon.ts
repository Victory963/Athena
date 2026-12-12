import { execFile } from "child_process";
import { access, constants, lstat, readdir } from "fs/promises";
import os from "os";
import path from "path";
import type { BasicsItem, BasicsReport } from "../basics";
import { KIND_LABEL, SCOPE_LABEL, type Exposure, type ExposureReading } from "../basics/exposure";
import { SURFACE_LABEL, type Surface } from "./attack";
import type { ThreatIntel } from "./threat-intel";

/**
 * Station two: am I exposed to what the report describes?
 *
 * It reads this one computer, from its configuration, at this moment. It connects to nothing, sends
 * nothing and tries nothing: whether a service that listens can really be broken into is something
 * configuration cannot say, and the report says so every time. What it can say is which of the
 * things the report's techniques need are present here, which listeners deserve a look first, and,
 * supposing a listener were taken over, what the account that runs it could reach.
 */

export type HostFacts = {
  /** Folders a web server serves, with the script files in them. Null when they could not be read; `unreadable` marks a folder that is there and could not be listed. */
  webRoots: { dir: string; scripts: number; recent: string[]; rising: boolean; unreadable?: boolean }[] | null;
  /** A shell whose parent is a web server process, right now. Null when the process list could not be read. */
  serverShells: { parent: string; shell: string }[] | null;
  shadow: { readableByMe: boolean; worldReadable: boolean } | null;
  privateKeys: { count: number; loose: number } | null;
  /** Names of credential files of cloud and developer tools that exist in the home folder. Names only. */
  cloudFiles: string[] | null;
};

const SCRIPT = /\.(?:php\d?|phtml|jsp|jspx|asp|aspx|ashx|cgi|pl)$/i;
const WEB_SERVER = /^(?:nginx|apache2?|httpd|php-fpm[\d.]*|php\d*-fpm|lighttpd|caddy|tomcat\d*|catalina|jetty|w3wp(?:\.exe)?)$/i;
const SHELL = /^(?:sh|bash|dash|zsh|ksh|fish|cmd\.exe|powershell(?:\.exe)?|pwsh)$/i;
const RECENT_MS = 72 * 3_600_000;
const WALK_MAX = 3000;
const CLOUD_FILES = [".aws/credentials", ".azure", ".config/gcloud", ".kube/config", ".docker/config.json", ".npmrc", ".netrc", ".git-credentials", ".config/gh/hosts.yml"];

function run(command: string, args: string[], timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4_000_000 }, (error, stdout) => resolve(error ? null : String(stdout)));
  });
}

/** Files named alike with a number that counts up ("s1.php", "s2.php", "s3.php"): a program trying again until one works. */
export function risingNames(names: string[]): boolean {
  const stems = new Map<string, Set<number>>();
  for (const name of names) {
    const hit = /^(.*?)(\d{1,4})(\.[a-z0-9]{1,6})$/i.exec(name);
    if (!hit) continue;
    const key = `${hit[1]}*${hit[3]}`.toLowerCase();
    if (!stems.has(key)) stems.set(key, new Set());
    stems.get(key)?.add(Number(hit[2]));
  }
  return [...stems.values()].some((numbers) => numbers.size >= 3);
}

async function readWebRoots(roots: string[], now: number): Promise<HostFacts["webRoots"]> {
  const out: NonNullable<HostFacts["webRoots"]> = [];
  let budget = WALK_MAX;
  for (const root of roots) {
    const top = await lstat(root).catch(() => null);
    if (!top || !top.isDirectory()) continue;
    // A folder that is there and cannot be listed is not an empty folder.
    if ((await readdir(root).then(() => true, () => false)) === false) {
      out.push({ dir: root, scripts: 0, recent: [], rising: false, unreadable: true });
      continue;
    }
    let scripts = 0;
    const recent: string[] = [];
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 3 || budget <= 0) return;
      for (const name of await readdir(dir).catch(() => [] as string[])) {
        if (budget-- <= 0) return;
        const full = path.join(dir, name);
        // Links are not followed: a link in a web root must not lead the reading somewhere else.
        const entry = await lstat(full).catch(() => null);
        if (!entry || entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) await walk(full, depth + 1);
        else if (entry.isFile() && SCRIPT.test(name)) {
          scripts += 1;
          if (now - entry.mtimeMs < RECENT_MS && recent.length < 40) recent.push(name);
        }
      }
    };
    await walk(root, 0);
    out.push({ dir: root, scripts, recent: recent.slice(0, 8), rising: risingNames(recent) });
  }
  return out;
}

/** The pairs "web server process → shell" in a process list of the form "pid ppid name" per line. */
export function serverShellsIn(listing: string): { parent: string; shell: string }[] {
  const names = new Map<string, string>();
  const rows: { pid: string; ppid: string; name: string }[] = [];
  for (const line of listing.split("\n")) {
    const hit = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line);
    if (!hit) continue;
    names.set(hit[1], hit[3]);
    rows.push({ pid: hit[1], ppid: hit[2], name: hit[3] });
  }
  const found: { parent: string; shell: string }[] = [];
  for (const row of rows) {
    const parent = names.get(row.ppid);
    if (parent && SHELL.test(row.name) && WEB_SERVER.test(parent)) found.push({ parent, shell: row.name });
  }
  return found.slice(0, 20);
}

/** Read the few facts about this machine that the check does not already read. Names and counts only; nothing is opened. */
export async function readHostFacts(input: { home?: string; webRoots?: string[]; now?: number } = {}): Promise<HostFacts> {
  const home = input.home ?? os.homedir();
  const now = input.now ?? Date.now();
  const roots = input.webRoots ?? ["/var/www", "/srv/www", "/srv/http", "/usr/share/nginx/html", path.join(home, "public_html")];
  const webRoots = await readWebRoots(roots, now).catch(() => null);
  const listing = process.platform === "win32" ? null : await run("ps", ["-eo", "pid=,ppid=,comm="], 4000);
  const serverShells = listing == null ? null : serverShellsIn(listing);
  const shadow =
    process.platform === "win32"
      ? null
      : await lstat("/etc/shadow").then(
          async (entry) => ({
            readableByMe: await access("/etc/shadow", constants.R_OK).then(
              () => true,
              () => false,
            ),
            worldReadable: (entry.mode & 0o004) !== 0,
          }),
          () => null,
        );
  const privateKeys = await readdir(path.join(home, ".ssh")).then(
    async (names) => {
      let count = 0;
      let loose = 0;
      for (const name of names.slice(0, 200)) {
        if (!/^id_[\w-]+$|\.(?:pem|key)$/i.test(name) || name.endsWith(".pub")) continue;
        const entry = await lstat(path.join(home, ".ssh", name)).catch(() => null);
        if (!entry || !entry.isFile()) continue;
        count += 1;
        if (process.platform !== "win32" && (entry.mode & 0o077) !== 0) loose += 1;
      }
      return { count, loose };
    },
    (error: NodeJS.ErrnoException) => (error.code === "ENOENT" ? { count: 0, loose: 0 } : null),
  );
  const cloudFiles: string[] = [];
  for (const name of CLOUD_FILES) if (await lstat(path.join(home, name)).catch(() => null)) cloudFiles.push(name);
  return { webRoots, serverShells, shadow, privateKeys, cloudFiles };
}

export type SurfaceState = "present" | "absent" | "unread" | "not-here";
export type SurfaceStatus = { surface: Surface; techniques: string[]; state: SurfaceState; evidence: string };
export type Candidate = { what: string; why: string; severity: 1 | 2 | 3; surface: Surface };
export type AttackPath = { entry: string; reach: string[]; impact: "high" | "medium" | "low"; why: string };
export type Recon = {
  listeners: number;
  beyond: number;
  surfaces: SurfaceStatus[];
  candidates: Candidate[];
  paths: AttackPath[];
  /** Never true: configuration cannot confirm that something can be broken into. */
  confirmed: false;
  limits: string[];
  summary: string;
};

const item = (basics: BasicsReport | null | undefined, id: BasicsItem["id"]) => basics?.items.find((entry) => entry.id === id) ?? null;
const label = (entry: Exposure) => `${entry.proto === "udp" ? "UDP " : ""}${entry.port}（${KIND_LABEL[entry.kind]}${entry.process ? `，${entry.process}` : "，读不到是哪个程序"}，${SCOPE_LABEL[entry.scope]}）`;

/**
 * What the report's techniques need, looked for on this machine.
 *
 * `basics` is the check as it was just read (ports apart): the remote-login, credentials, patch and
 * backup items are taken from it so that nothing is read twice.
 */
export function assessExposure(input: { intel: ThreatIntel; exposure: ExposureReading; host: HostFacts; basics?: BasicsReport | null; wsl?: boolean }): Recon {
  const { intel, exposure, host, basics } = input;
  const beyond = exposure.items.filter((entry) => entry.scope !== "loopback" && entry.kind !== "athena");
  const webLike = beyond.filter((entry) => entry.kind === "web" || entry.kind === "dev-server" || entry.kind === "admin-console" || WEB_SERVER.test(entry.process ?? ""));
  const remote = beyond.filter((entry) => entry.kind === "remote-access");
  const stores = beyond.filter((entry) => entry.kind === "data-store");
  const login = item(basics, "remote-login");
  const credentials = item(basics, "credentials");
  const patch = item(basics, "patch");
  const backup = item(basics, "backup");
  const canary = item(basics, "canary");
  const secrets = Array.isArray(credentials?.detail.secrets) ? (credentials?.detail.secrets as unknown[]).length : null;
  const scripts = (host.webRoots ?? []).reduce((sum, root) => sum + root.scripts, 0);
  const recent = (host.webRoots ?? []).flatMap((root) => root.recent);
  const names = (list: Exposure[]) => list.slice(0, 4).map(label).join("、") + (list.length > 4 ? ` 等 ${list.length} 个` : "");

  const status = (surface: Surface): { state: SurfaceState; evidence: string } => {
    switch (surface) {
      case "listener":
        if (!exposure.ok) return { state: "unread", evidence: "监听端口这次没读到。" };
        return beyond.length ? { state: "present", evidence: `有 ${beyond.length} 个监听不限于本机：${names(beyond)}。` } : { state: "absent", evidence: "没有不限于本机的监听。" };
      case "web-listener":
        if (!exposure.ok) return { state: "unread", evidence: "监听端口这次没读到。" };
        return webLike.length ? { state: "present", evidence: `不限于本机的网页或开发服务 ${webLike.length} 个：${names(webLike)}。` } : { state: "absent", evidence: "没有不限于本机的网页或接口服务。" };
      case "remote-login":
        if (!exposure.ok) return { state: "unread", evidence: "监听端口这次没读到。" };
        return remote.length ? { state: "present", evidence: `远程登录入口 ${remote.length} 个不限于本机：${names(remote)}。` } : { state: "absent", evidence: "常见的远程登录端口上没有不限于本机的监听。" };
      case "password-login": {
        const only = login?.detail.passwordOnly;
        if (only === true) return { state: "present", evidence: "远程登录只凭口令就能进。" };
        if (only === false) return { state: "absent", evidence: "远程登录不是只凭口令就能进的。" };
        return { state: "unread", evidence: "远程登录怎么设的，这次读不出来。" };
      }
      case "web-root": {
        if (host.webRoots == null && host.serverShells == null) return { state: "unread", evidence: "网站目录和进程表都没读到。" };
        const shells = host.serverShells ?? [];
        if (shells.length) return { state: "present", evidence: `现在有 ${shells.length} 个命令行是网页服务器进程拉起来的（${shells.slice(0, 3).map((pair) => `${pair.parent} → ${pair.shell}`).join("、")}）。` };
        if (scripts) return { state: "present", evidence: `网站目录里有 ${scripts} 个脚本文件，最近三天改过的 ${recent.length} 个${recent.length ? `（${recent.slice(0, 4).join("、")}）` : ""}。${host.serverShells == null ? "进程表这次没读到。" : ""}` };
        // Nothing found is "absent" only when both halves were read: a process list that was not read, or a folder that could not be listed, is not a clean one.
        const locked = (host.webRoots ?? []).filter((root) => root.unreadable).length;
        const folders = host.webRoots == null ? "网站目录这次没读到" : locked ? `有 ${locked} 个网站目录在，但列不出里面的文件` : "常见的网站目录里没有脚本文件";
        const processes = host.serverShells == null ? "进程表这次没读到" : "没有网页服务器拉起的命令行";
        return host.webRoots == null || host.serverShells == null || locked ? { state: "unread", evidence: `${folders}；${processes}。` } : { state: "absent", evidence: "常见的网站目录里没有脚本文件，也没有网页服务器拉起的命令行。" };
      }
      case "secrets-in-files": {
        const files = host.cloudFiles ?? [];
        if (secrets == null && host.cloudFiles == null) return { state: "unread", evidence: "放密钥的文件这次没读到。" };
        const settings = secrets == null ? "Athena 的设置文件这次没读到" : `Athena 的设置文件里有 ${secrets} 个密钥`;
        const home = host.cloudFiles == null ? "用户目录里的凭据文件这次没读到" : `用户目录里有 ${files.length} 个云和开发工具的凭据文件${files.length ? `（${files.join("、")}）` : ""}`;
        if ((secrets ?? 0) > 0 || files.length) return { state: "present", evidence: `${settings}；${home}。只读了名字，没有读内容。` };
        // One half read and empty, the other not read: that is not "none here".
        if (secrets == null || host.cloudFiles == null) return { state: "unread", evidence: `${settings}；${home}。` };
        return { state: "absent", evidence: "Athena 的设置文件里没有密钥，用户目录里也没有常见的凭据文件。" };
      }
      case "private-keys":
        if (!host.privateKeys) return { state: "unread", evidence: "私钥文件夹这次没读到。" };
        return host.privateKeys.count ? { state: "present", evidence: `有 ${host.privateKeys.count} 个私钥文件${host.privateKeys.loose ? `，其中 ${host.privateKeys.loose} 个别的账户也读得到` : "，都只有自己的账户能读"}。只看了文件名和权限。` } : { state: "absent", evidence: "没有找到私钥文件。" };
      case "shadow":
        if (!host.shadow) return { state: "unread", evidence: "这台系统上没有这个文件，或者读不到它的权限。" };
        return host.shadow.readableByMe || host.shadow.worldReadable ? { state: "present", evidence: "系统口令文件现在的账户读得到：被接管的服务也读得到。" } : { state: "absent", evidence: "系统口令文件现在的账户读不到。" };
      case "accounts":
      case "ssh-keys":
      case "scheduled":
      case "autostart": {
        // Every computer has these. Whether anyone is watching them is what the check's own item on the watch says.
        const watch = item(basics, "coverage");
        const watching = !watch ? "值守在不在跑，这次没读到" : watch.grade === "ok" ? "值守在跑，每分钟看一次，新出现的会报" : `值守现在的情况：${watch.summary}`;
        return { state: "present", evidence: `这台电脑当然有。${watching}。` };
      }
      case "backup":
        if (!backup) return { state: "unread", evidence: "备份这一项这次没读。" };
        return backup.grade === "ok" ? { state: "absent", evidence: `备份是好的：${backup.summary}` } : { state: "present", evidence: `备份有缺口：${backup.summary}${canary && canary.grade !== "ok" ? ` 诱饵文件：${canary.summary}` : ""}` };
      case "database":
        if (!exposure.ok) return { state: "unread", evidence: "监听端口这次没读到。" };
        return stores.length ? { state: "present", evidence: `数据库类的服务 ${stores.length} 个不限于本机：${names(stores)}。` } : { state: "absent", evidence: "没有不限于本机的数据库服务。" };
      case "patch":
        if (!patch || patch.grade === "unknown") return { state: "unread", evidence: "更新的情况这次读不出来。" };
        return patch.grade === "ok" ? { state: "absent", evidence: patch.summary } : { state: "present", evidence: patch.summary };
      case "outbound":
        return { state: "unread", evidence: "从配置里读不到这台电脑连出去了什么。" };
      case "cloud": {
        const files = (host.cloudFiles ?? []).filter((name) => /aws|azure|gcloud|kube/.test(name));
        return { state: "not-here", evidence: `Athena 不读任何云租户。${files.length ? `但这台电脑上有云凭据文件（${files.join("、")}）：它们能打开云上的什么，要到云控制台去看。` : "这台电脑上也没有找到云凭据文件。"}` };
      }
      case "directory":
        return { state: "not-here", evidence: "Athena 不读 Windows 域。" };
      default:
        return { state: "not-here", evidence: "这是对方那一侧的事，这台电脑上没有可看的。" };
    }
  };

  const bySurface = new Map<Surface, string[]>();
  for (const technique of intel.techniques) bySurface.set(technique.surface, [...(bySurface.get(technique.surface) ?? []), technique.id]);
  const surfaces: SurfaceStatus[] = [...bySurface.entries()].filter(([surface]) => surface !== "none").map(([surface, techniques]) => ({ surface, techniques, ...status(surface) }));

  const candidates: Candidate[] = [];
  for (const entry of exposure.urgent.filter((urgent) => urgent.scope !== "loopback" && urgent.kind !== "athena").slice(0, 8)) {
    candidates.push({ what: label(entry), why: entry.process ? `${KIND_LABEL[entry.kind]}不限于本机` : "不限于本机，又读不到是哪个程序开的", severity: entry.priority >= 9 ? 3 : 2, surface: entry.kind === "remote-access" ? "remote-login" : entry.kind === "data-store" ? "database" : "listener" });
  }
  if (host.serverShells?.length) candidates.push({ what: `网页服务器拉起的命令行 ${host.serverShells.length} 个`, why: "报告里写的入侵迹象之一：网页服务器进程启动命令行", severity: 3, surface: "web-root" });
  for (const root of host.webRoots ?? []) {
    if (root.rising) candidates.push({ what: `${root.dir} 里一组名字递增的新脚本`, why: "报告里写的入侵迹象之一：名字递增的网页后门，程序改到能用为止", severity: 3, surface: "web-root" });
    else if (root.recent.length) candidates.push({ what: `${root.dir} 里最近三天改过的脚本 ${root.recent.length} 个`, why: "如果不是你自己改的，值得看一眼", severity: 2, surface: "web-root" });
  }
  if (host.privateKeys?.loose) candidates.push({ what: `${host.privateKeys.loose} 个私钥文件别的账户也读得到`, why: "被接管的服务可以直接拿走", severity: 2, surface: "private-keys" });
  if (host.shadow && (host.shadow.readableByMe || host.shadow.worldReadable)) candidates.push({ what: "系统口令文件现在的账户读得到", why: "被接管的服务可以拿去离线猜口令", severity: 2, surface: "shadow" });
  if (login?.detail.passwordOnly === true && remote.length) candidates.push({ what: "远程登录只凭口令", why: "密码喷洒和口令猜测打的就是这种入口", severity: 3, surface: "password-login" });

  // Suppose a listener that is open beyond this machine were taken over: what could it reach?
  const reach: string[] = [];
  if ((secrets ?? 0) > 0) reach.push(`Athena 设置文件里的 ${secrets} 个密钥`);
  if (host.privateKeys?.count) reach.push(`${host.privateKeys.count} 个私钥文件`);
  const cloud = (host.cloudFiles ?? []).filter((name) => /aws|azure|gcloud|kube/.test(name));
  if (cloud.length) reach.push(`云凭据文件（${cloud.join("、")}）`);
  const tools = (host.cloudFiles ?? []).filter((name) => !/aws|azure|gcloud|kube/.test(name));
  if (tools.length) reach.push(`开发工具的凭据文件（${tools.join("、")}）`);
  reach.push("这个账户能读的文件，包括 Athena 的账本");
  const sensitive = reach.length > 1;
  // Whether the three readings about credentials were all taken. When one was not, "no credential files found" cannot be said.
  const credentialsUnread = secrets == null || host.privateKeys == null || host.cloudFiles == null;
  if (credentialsUnread) reach.push("凭据文件这次没读全，还够得到什么说不全");
  // On Linux the system shows the program behind a socket only for this account's own processes, so a
  // name means "runs as you". Windows shows the name of every program: there the account is not known,
  // and the path is worked out for the worst case and says so.
  const account = exposure.platform === "win32" ? "Windows 上读得到程序名，读不出它以哪个账户运行，这里按它够得到你的文件算" : "它以你的账户运行";
  const paths: AttackPath[] = [];
  const seen = new Set<string>();
  for (const entry of beyond) {
    const key = `${entry.process ?? "?"}:${entry.port}`;
    if (seen.has(key) || paths.length >= 12) continue;
    seen.add(key);
    if (!entry.process) {
      paths.push({ entry: label(entry), reach: ["读不到它以哪个账户运行，够得到什么说不出"], impact: "medium", why: "别的账户或系统服务开的：先确认是谁" });
      continue;
    }
    const impact: AttackPath["impact"] = sensitive && entry.scope === "all" ? "high" : sensitive || credentialsUnread ? "medium" : "low";
    const where = entry.scope === "all" ? "对所有网络接口开放" : "对局域网开放";
    paths.push({ entry: label(entry), reach, impact, why: sensitive ? `${account}，${where}` : credentialsUnread ? `${account}，${where}；凭据文件这次没读全，所以不评成低` : `${account}，但没有找到凭据文件` });
  }
  paths.sort((a, b) => ["high", "medium", "low"].indexOf(a.impact) - ["high", "medium", "low"].indexOf(b.impact));

  const limits = [
    "这是此刻、只凭配置做的读数：没有连接任何端口，没有尝试任何事，没有利用任何东西。",
    "一个监听端口到底能不能被打进来，从配置里确认不了。",
    "没有发现不等于安全；列出的路径是「如果被接管，够得到什么」，不是有人走过的证据。",
    "「不限于本机」说的是监听范围，防火墙和路由器有没有挡住它，Athena 不读。",
    ...(input.wsl ? ["现在读的是 WSL 里的 Linux 这一侧；Windows 那一侧自己的端口和远程桌面不在这次读数里。"] : []),
    "这不能代替经过授权的渗透测试。",
  ];
  const present = surfaces.filter((entry) => entry.state === "present").length;
  const unread = surfaces.filter((entry) => entry.state === "unread").length;
  const summary = `${exposure.ok ? `这台电脑有 ${exposure.items.length} 个监听端口，${beyond.length} 个不限于本机。` : "监听端口这次没读到。"}报告里的技术要用到 ${surfaces.length} 类东西：这里有的 ${present} 类，读不到的 ${unread} 类。先看的候选 ${candidates.length} 个；假设被接管后的路径 ${paths.length} 条（高 ${paths.filter((p) => p.impact === "high").length}，中 ${paths.filter((p) => p.impact === "medium").length}，低 ${paths.filter((p) => p.impact === "low").length}）。到底能不能被打进来，从配置里确认不了。`;
  return { listeners: exposure.items.length, beyond: beyond.length, surfaces, candidates, paths, confirmed: false, limits, summary };
}

const STATE_LABEL: Record<SurfaceState, string> = { present: "这里有", absent: "这里没有", unread: "读不到", "not-here": "不在这台电脑上" };

export function reportRecon(recon: Recon): string {
  const lines: string[] = ["# 侦察：我暴露吗", "", recon.summary, "", "## 报告里的技术要用到的东西，这台电脑上有没有", ""];
  if (!recon.surfaces.length) lines.push("报告里没有读出可以对到这台电脑上的技术。", "");
  else {
    lines.push("| 要用到的东西 | 技术 | 这台电脑上 | 读到的 |", "| --- | --- | --- | --- |");
    for (const entry of recon.surfaces) lines.push(`| ${SURFACE_LABEL[entry.surface]} | ${entry.techniques.join(" ")} | ${STATE_LABEL[entry.state]} | ${entry.evidence} |`);
    lines.push("");
  }
  lines.push("## 先看的候选", "");
  if (!recon.candidates.length) lines.push("没有排到前面的候选。", "");
  else recon.candidates.forEach((entry, index) => lines.push(`${index + 1}. ${entry.what}：${entry.why}。`));
  lines.push("", "## 假设被接管，够得到什么", "");
  if (!recon.paths.length) lines.push("没有不限于本机的监听，所以没有路径可走。", "");
  else {
    lines.push("| 影响 | 入口 | 够得到 | 为什么 |", "| --- | --- | --- | --- |");
    for (const entry of recon.paths) lines.push(`| ${entry.impact === "high" ? "高" : entry.impact === "medium" ? "中" : "低"} | ${entry.entry} | ${entry.reach.join("；")} | ${entry.why} |`);
    lines.push("");
  }
  lines.push("## 这次读数的边界", "", ...recon.limits.map((entry) => `- ${entry}`));
  return lines.join("\n");
}
