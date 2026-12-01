import { execFile } from "child_process";
import { readFile, readdir } from "fs/promises";
import path from "path";
import { isSystemProcess, type Exposure } from "./exposure";
import type { Grade } from "./patch";

/**
 * How the remote way into this machine is locked.
 *
 * In the ransomware case the Bank of Japan described, an administrator account
 * of a contractor leaked and multi-factor authentication had not been applied.
 * On one machine the equivalent question is: if a remote login service is
 * listening, does a password alone open it? This reads the settings that
 * answer that, and only when such a service is actually listening.
 *
 * SSH: the daemon's configuration files (readable by ordinary users on Linux and Windows).
 * Remote Desktop (Windows): whether it requires Network Level Authentication.
 * Any other remote-access service is named and marked "could not be read".
 * Read-only; no login is attempted against anything.
 */
export type RemoteLoginReading = {
  /** Null when the listening sockets themselves could not be read. */
  listening: boolean | null;
  service: "ssh" | "rdp" | "other" | null;
  /** A password alone is enough to log in. Null when the setting could not be read. */
  passwordOnly: boolean | null;
  rootLogin: boolean | null;
  grade: Grade;
  note: string;
};

export type SshdSettings = {
  /** A password alone opens the door, for everyone. Null when it could not be told. */
  password: boolean | null;
  root: boolean | null;
  /** A Match block turns password login back on for some users or addresses. */
  forSome: boolean;
  /** Why it could not be told: there is no configuration file to read, or part of it could not be followed. */
  why?: "no-config" | "partial";
};

/** One line of sshd_config → keyword and value words, without quotes. Null for blanks and comments. A "#" word starts a comment that runs to the end of the line. */
function sshdLine(raw: string): { key: string; words: string[] } | null {
  const line = raw.trim();
  if (!line || line.startsWith("#")) return null;
  const [key, ...rest] = line.split(/[\s=]+/);
  const comment = rest.findIndex((word) => word.startsWith("#"));
  return { key: key.toLowerCase(), words: (comment < 0 ? rest : rest.slice(0, comment)).map((word) => word.replace(/^"(.*)"$/, "$1")).filter(Boolean) };
}

/**
 * A Match pattern list that leaves nobody out: "*", or a list with "*" in it. Exclusions in the same
 * list ("*,!root") still leave almost everyone in, which is what matters for "does a password open
 * the door". For addresses, the two ranges that cover everything count as well.
 */
function coversEveryone(patterns: string): boolean {
  const parts = patterns.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.some((part) => part === "*" || part === "0.0.0.0/0" || part === "::/0");
}

/** AuthenticationMethods lists acceptable combinations; a password opens the door on its own only if one of them is exactly that. */
function passwordAlone(methods: string[], password: boolean, prompted: boolean): boolean {
  const entries = methods.map((entry) => entry.toLowerCase());
  if (entries.includes("any")) return password || prompted;
  return (password && entries.includes("password")) || (prompted && entries.some((entry) => entry === "keyboard-interactive" || /^keyboard-interactive:[^,]+$/.test(entry)));
}

/**
 * sshd configuration, file by file in the order sshd reads them → whether a password alone opens
 * the door, and whether root may log in directly.
 *
 * - The first value sshd sees for a keyword wins.
 * - A `Match` block narrows settings for some users or addresses and ends with its file. Its lines
 *   do not change the answer for everyone, but a block that turns password login back on is
 *   reported: for the users or addresses it names, a password is enough again.
 * - A `Match all`, or one whose every pattern is `*`, holds for everyone: what it sets replaces the
 *   general setting, as it does in sshd.
 * - "A password alone" is also true when keyboard-interactive login is on together with PAM: that
 *   asks for the account password too, whatever PasswordAuthentication says.
 * - AuthenticationMethods lists the acceptable combinations. "publickey,password" needs the key as well.
 */
export function parseSshdFiles(files: string[]): SshdSettings {
  let byPassword: boolean | null = null;
  let keyboard: boolean | null = null;
  let pam: boolean | null = null;
  let root: boolean | null = null;
  let methods: string[] | null = null;
  let forSome = false;
  // What a Match block that holds for everyone sets. The first such block to set a keyword wins.
  const forAll: { byPassword: boolean | null; keyboard: boolean | null; root: boolean | null; methods: string[] | null } = { byPassword: null, keyboard: null, root: null, methods: null };
  for (const text of files) {
    let matched = false;
    let everyone = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = sshdLine(raw);
      if (!line) continue;
      if (line.key === "match") {
        matched = true;
        // "Match all", or criteria in pairs whose every pattern is "*".
        const words = line.words;
        everyone = (words.length === 1 && /^all$/i.test(words[0])) || (words.length > 0 && words.length % 2 === 0 && words.every((word, index) => index % 2 === 0 || coversEveryone(word)));
        continue;
      }
      const yes = /^yes$/i.test(line.words[0] ?? "");
      if (matched && everyone) {
        if (line.key === "passwordauthentication") forAll.byPassword ??= yes;
        if (line.key === "kbdinteractiveauthentication" || line.key === "challengeresponseauthentication") forAll.keyboard ??= yes;
        if (line.key === "permitrootlogin") forAll.root ??= yes;
        if (line.key === "authenticationmethods") forAll.methods ??= line.words;
        continue;
      }
      if (matched) {
        // Inside a Match block: only note whether it lets a password in again.
        if ((line.key === "passwordauthentication" || line.key === "kbdinteractiveauthentication" || line.key === "challengeresponseauthentication") && yes) forSome = true;
        if (line.key === "authenticationmethods" && passwordAlone(line.words, true, true)) forSome = true;
        continue;
      }
      switch (line.key) {
        case "passwordauthentication":
          byPassword ??= yes;
          break;
        case "kbdinteractiveauthentication":
        case "challengeresponseauthentication":
          keyboard ??= yes;
          break;
        case "usepam":
          pam ??= yes;
          break;
        case "permitrootlogin":
          root ??= yes;
          break;
        case "authenticationmethods":
          methods ??= line.words;
          break;
      }
    }
  }
  // OpenSSH's own defaults: passwords allowed, keyboard-interactive allowed, PAM off.
  const password = forAll.byPassword ?? byPassword ?? true;
  const prompted = (pam ?? false) && (forAll.keyboard ?? keyboard ?? true);
  const required = forAll.methods ?? methods;
  const alone = required ? passwordAlone(required, password, prompted) : password || prompted;
  return { password: alone, root: forAll.root ?? root ?? false, forSome: !alone && forSome };
}

/** One file's worth of sshd_config. */
export function parseSshd(text: string): SshdSettings {
  return parseSshdFiles([text]);
}

function run(command: string, args: string[], timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 200_000 }, (error, stdout) => resolve(error ? null : String(stdout ?? "")));
  });
}

/** sshd takes "Include path" and "Include=path" alike. */
const INCLUDE = /^\s*include(?:\s*=\s*|\s+)(\S.*)$/i;

/**
 * Read sshd's configuration the way sshd does: the main file, with the drop-ins taken in at the
 * place of its Include line. Whatever could change the answer and cannot be followed makes the
 * whole answer "could not be read": a drop-in or the drop-in folder this account may not open
 * (cloud images write the password switch into a file only root can read), an Include of anything
 * but the one drop-in folder beside the main file, several paths on one Include line, an Include
 * that stands inside a Match block. Guessing "keys only" there would be the dangerous mistake.
 *
 * `base` stands in for the folder sshd keeps its files in (tests). With it, the stock line
 * "Include /etc/ssh/sshd_config.d/*.conf" means the drop-in folder under `base`.
 */
export async function readSshd(base?: string): Promise<SshdSettings> {
  const unknown: SshdSettings = { password: null, root: null, forSome: false, why: "partial" };
  try {
    // OpenSSH for Windows keeps the same file under %ProgramData%\ssh.
    const windows = process.platform === "win32";
    const home = base ?? (windows ? path.join(process.env.ProgramData ?? "C:\\ProgramData", "ssh") : "/etc/ssh");
    const main = await readFile(path.join(home, "sshd_config"), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error?.code === "ENOENT") return null;
      throw error;
    });
    // No configuration file where sshd keeps it: whatever listens is not configured from here.
    if (main == null) return { ...unknown, why: "no-config" };
    const lines = main.split(/\r?\n/);
    const includes = lines.map((line, index) => ({ index, target: INCLUDE.exec(line)?.[1] ?? null })).filter((item) => item.target !== null);
    if (!includes.length) return parseSshdFiles([main]);
    if (includes.length > 1) return unknown;
    // Exactly one path, and it has to be the drop-in folder that is read below.
    const targets = (includes[0].target as string).trim().split(/\s+/).map((word) => word.replace(/^"(.*)"$/, "$1"));
    if (targets.length !== 1) return unknown;
    const plain = (value: string) => {
      const slashed = value.replace(/\\/g, "/").replace(/\/+/g, "/");
      return windows ? slashed.toLowerCase() : slashed;
    };
    const accepted = new Set(
      ["sshd_config.d/*.conf", `${home}/sshd_config.d/*.conf`, ...(base ? ["/etc/ssh/sshd_config.d/*.conf"] : []), ...(windows ? ["__PROGRAMDATA__/ssh/sshd_config.d/*.conf"] : [])].map(plain),
    );
    if (!accepted.has(plain(targets[0]))) return unknown;
    const at = includes[0].index;
    // An Include after a Match line belongs to that block, and so does the rest of the main file.
    if (lines.slice(0, at).some((line) => sshdLine(line)?.key === "match")) return unknown;
    const dir = path.join(home, "sshd_config.d");
    // A folder that is not there holds no drop-ins. A folder that cannot be listed may hold the line that decides.
    const names = (await readdir(dir).catch((error: NodeJS.ErrnoException) => {
      if (error?.code === "ENOENT") return [] as string[];
      throw error;
    }))
      .filter((name) => name.endsWith(".conf") && !name.startsWith("."))
      .sort();
    const dropIns: string[] = [];
    for (const name of names) {
      const text = await readFile(path.join(dir, name), "utf8");
      if (text.split(/\r?\n/).some((line) => INCLUDE.test(line))) return unknown;
      dropIns.push(text);
    }
    return parseSshdFiles([lines.slice(0, at).join("\n"), ...dropIns, lines.slice(at + 1).join("\n")]);
  } catch {
    return unknown;
  }
}

async function readRdpNla(): Promise<boolean | null> {
  const script = "$v = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp' -ErrorAction SilentlyContinue).UserAuthentication; if ($null -eq $v) { 'unknown' } else { [string]$v }";
  const out = (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], 8000))?.trim();
  if (out === "1") return true;
  if (out === "0") return false;
  return null;
}

export function gradeRemoteLogin(reading: Pick<RemoteLoginReading, "listening" | "passwordOnly" | "rootLogin">, reach: "all" | "lan" | "loopback" | null): Grade {
  if (reading.listening == null) return "unknown";
  if (!reading.listening) return "ok";
  if (reading.passwordOnly == null) return "unknown";
  if (reading.passwordOnly && reach === "all") return "action";
  if (reading.passwordOnly || reading.rootLogin) return "attention";
  return "ok";
}

const WORSE: Record<Grade, number> = { ok: 0, unknown: 1, attention: 2, action: 3 };

/** Said whenever Athena runs inside WSL: the Windows side has its own remote ways in, and they are not read here. */
const WSL_NOTE = "读的是 WSL 这一侧。Windows 那一侧的 SSH 和远程桌面，从 WSL 里读不到：在 Windows 的「设置 → 系统 → 远程桌面」和「可选功能 → OpenSSH 服务器」里看一眼。";

/** How to see who owns a socket, in the words of the system Athena runs on. */
const WHO_LISTENS = process.platform === "win32" ? "用管理员身份打开 PowerShell，运行 Get-NetTCPConnection -State Listen 可以看到是哪个进程。" : "用管理员权限运行 ss -ltnp 可以看到是谁。";

/**
 * `ok: false` says the listening sockets could not be read at all. Then nothing is known about
 * remote logins, and the item must say that and not "none".
 */
export async function readRemoteLogin(items: Exposure[], options: { wsl?: boolean; ok?: boolean; udpOk?: boolean } = {}): Promise<RemoteLoginReading> {
  if (options.ok === false) {
    return {
      listening: null,
      service: null,
      passwordOnly: null,
      rootLogin: null,
      grade: "unknown",
      note: `监听端口这次没读到，所以说不出这台电脑有没有对外开着远程登录入口。${options.wsl ? WSL_NOTE : ""}`,
    };
  }
  const remote = items.filter((item) => item.kind === "remote-access" && item.scope !== "loopback");
  // A socket open beyond this machine whose program could not be named may be a remote login on any
  // port (an sshd on 443 or 2222): it keeps this item from saying there is none.
  const unnamed = items.filter((item) => item.scope !== "loopback" && !item.process && item.kind !== "remote-access" && item.kind !== "athena");
  // So does one whose program has a name that fits none of the kinds: the name alone does not say what it lets in.
  // The parts of Windows that listen on every machine are not strangers.
  const strangers = items.filter((item) => item.scope !== "loopback" && item.process && item.kind === "other" && !isSystemProcess(item.process));
  // VPNs listen on UDP. When that listing failed, "no VPN" was not read.
  const udpNote = options.udpOk === false ? "UDP 端口这次没读到，VPN 那一类入口有没有开着说不出。" : "";
  const ports = (list: Exposure[]) => [...new Set(list.map((item) => item.port))].slice(0, 6).join("、");
  const unnamedNote = [
    unnamed.length ? `有 ${unnamed.length} 个对外的监听读不到是哪个程序开的（端口 ${ports(unnamed)}），多半属于别的账户或系统服务，其中可能有远程登录入口。${WHO_LISTENS}` : "",
    strangers.length
      ? `有 ${strangers.length} 个对外的监听是我不认识的程序开的（${[...new Set(strangers.map((item) => `${item.port} ${item.process}`))].slice(0, 6).join("、")}），它们是不是远程登录入口我说不出：确认每一个是什么、还用不用。`
      : "",
  ].join("");
  if (!remote.length) {
    if (unnamedNote || udpNote || options.wsl) {
      return {
        listening: false,
        service: null,
        passwordOnly: null,
        rootLogin: null,
        grade: "unknown",
        note: `常见的远程登录端口上没有监听。${udpNote}${unnamedNote}${options.wsl ? WSL_NOTE : ""}`,
      };
    }
    return { listening: false, service: null, passwordOnly: null, rootLogin: null, grade: "ok", note: "这台电脑没有对外开着远程登录入口（SSH、远程桌面、VPN）。" };
  }
  const reachOf = (list: Exposure[]) => (list.some((item) => item.scope === "all") ? "all" : "lan");
  // The sshd settings speak for a listener that is sshd, or one on port 22 whose program could not be
  // named. Another program on port 22 (dropbear, a container's own server) has its own settings.
  const ssh = remote.filter((item) => /^sshd/i.test(item.process ?? "") || (item.port === 22 && !item.process));
  const rdp = remote.filter((item) => item.port === 3389 && !ssh.includes(item));
  const rest = remote.filter((item) => !ssh.includes(item) && !rdp.includes(item));
  const parts: { grade: Grade; note: string }[] = [];
  let passwordOnly: boolean | null = null;
  let rootLogin: boolean | null = null;

  if (ssh.length) {
    const conf = await readSshd();
    passwordOnly = conf.password;
    rootLogin = conf.root;
    // What the files cannot show, said where the answer is the reassuring one.
    const limit = "（读的是 sshd 的配置文件。sshd 启动时另带了参数，或者这个端口上的其实不是系统自带的 sshd，就以 sudo sshd -T 显示的为准。）";
    parts.push({
      grade: gradeRemoteLogin({ listening: true, passwordOnly: conf.password, rootLogin: conf.root }, reachOf(ssh)),
      note:
        conf.password == null
          ? conf.why === "no-config"
            ? "SSH 的端口在监听，但在 sshd 通常放配置的地方没有找到配置文件，所以它怎么登录读不出来：可能不是系统自带的 sshd，或者配置放在别处。"
            : "SSH 在监听，但它的配置读不全（有读不到的配置片段，或者 Include 的写法不是自带的那一种），没法确认是否只凭口令就能登录。用 sudo sshd -T 可以看到实际生效的设置。"
          : conf.password
            ? `SSH 在监听，而且只凭口令就能登录${conf.root ? "，root 也能直接登录" : ""}。口令能被猜、被偷、被撞库：改成只用密钥（PasswordAuthentication no），或加上第二因素。`
            : conf.forSome
              ? `SSH 在监听。对所有人的设置是只接受密钥，但配置里有 Match 块对一部分用户或地址重新打开了口令登录：确认那是你有意留的${conf.root ? "。root 可以直接登录，建议关掉（PermitRootLogin no）" : ""}。`
              : `SSH 在监听，只接受密钥登录${conf.root ? "，但 root 可以直接登录，建议关掉（PermitRootLogin no）" : ""}。${limit}`,
    });
    if (conf.password === false && conf.forSome) parts.push({ grade: "attention", note: "" });
  }
  if (rdp.length) {
    const nla = process.platform === "win32" ? await readRdpNla() : null;
    if (passwordOnly == null && nla != null) passwordOnly = true;
    parts.push({
      grade: nla == null ? "unknown" : reachOf(rdp) === "all" ? "action" : "attention",
      note:
        nla == null
          ? "远程桌面在监听，它的设置读不到。"
          : `远程桌面在监听${nla ? "，要求网络级身份验证" : "，而且没有要求网络级身份验证"}。它只凭账户口令登录：不用的时候关掉，要用就放在 VPN 后面，并给账户加第二因素。`,
    });
  }
  if (rest.length) {
    const named = [...new Set(rest.map((item) => `${item.port}${item.process ? `（${item.process}）` : ""}`))].slice(0, 6);
    parts.push({ grade: "unknown", note: `还有 ${named.length} 个远程接入服务在监听：${named.join("、")}。它们的登录方式我读不到；确认每一个都要求密钥或第二因素，并且是最新版本。` });
  }
  if (unnamedNote) parts.push({ grade: "unknown", note: unnamedNote });
  if (udpNote) parts.push({ grade: "unknown", note: udpNote });
  // Inside WSL even a clean reading is only half of the machine.
  if (options.wsl) parts.push({ grade: "unknown", note: WSL_NOTE });
  const grade = parts.reduce<Grade>((worst, part) => (WORSE[part.grade] > WORSE[worst] ? part.grade : worst), "ok");
  return {
    listening: true,
    service: ssh.length ? "ssh" : rdp.length ? "rdp" : "other",
    passwordOnly,
    rootLogin,
    grade,
    note: parts.map((part) => part.note).join(""),
  };
}
