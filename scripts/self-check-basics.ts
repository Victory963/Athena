/**
 * Deterministic checks for the basics check (src/lib/os/basics) and the request
 * limiter. No network, no model, and nothing depends on the machine it runs
 * on: host readings are replaced by sample text, files live in a temporary
 * folder, and the ledger used is a temporary copy of the real one.
 */
import { createHash } from "crypto";
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, unlink, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { describeWatch, parseIntent, speakSuggestion } from "../src/lib/os/dot-mind";
import { ITEM_TITLE, fitDetail, gradeExposure, latestStored, parseFront, runBasics, speakBasics } from "../src/lib/os/basics";
import { SNAPSHOT_NAME, backupPosture, createBackup, decryptBuffer, encryptBuffer, ledgerFile, noteVerification, removeOld, stampOf, usablePassphrase, verifyBackup } from "../src/lib/os/basics/backup";
import { writeAtomic } from "../src/lib/os/basics/atomic";
import { CANARY_NAMES, canaryDecision, canaryFolders, checkCanaries, describeTrips, describeUnwatched, ignoredCanaryEntries, plantCanaries, resetCanaries, showFolder, tripFolders, tripKey, tripSignature, unwatchedFolders, withCanaryLock } from "../src/lib/os/basics/canary";
import { gradeCoverage, noteBeat, readCoverage } from "../src/lib/os/basics/coverage";
import { findBundleLeaks, gitIgnores, gitIgnoresEnv, gradeCredentials, parseEnv, publicSecretNames, readCredentials, scanSourceSecrets, scanText, secretNames, type GitFacts } from "../src/lib/os/basics/credentials";
import { chooseName, isSystemProcess, kindOf, parseSsProcesses, parseWindowsListeners, rankExposure, scopeOf, type ExposureReading } from "../src/lib/os/basics/exposure";
import { MIN_SAMPLE, ratio, readMetrics, speakRatio } from "../src/lib/os/basics/metrics";
import { dropNotices, findingSig, overflowId, peekNotices, queueNotice, speakNotice, speakOverflow, takeNotices } from "../src/lib/os/basics/notices";
import { daysBetween, gradePatch, notePending, parseAptUpgradable, parseAutoUpgrades, parseDpkgLastChange, parseWindowsPatch, type PatchReading } from "../src/lib/os/basics/patch";
import { gradeRemoteLogin, parseSshd, parseSshdFiles, readRemoteLogin, readSshd } from "../src/lib/os/basics/remote-login";
import { cutoff, pruneExpired, readRetention, retentionDays } from "../src/lib/os/basics/retention";
import { claimBreaker, decideBreakers, firstUnclaimed, isQuiet, seenSignatures, unclaimBreaker } from "../src/lib/os/local-breaker";
import { matchSymptom } from "../src/lib/os/triage";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const limiterModule = require("./rate-limit.cjs") as {
  LIMITS: Record<string, { max: number; windowMs: number }>;
  classify: (method: string, pathname: string) => string[];
  createLimiter: () => { check: (method: string, pathname: string, caller: string, now: number) => { ok: boolean; limited: string | null; retryAfterSec: number } };
  describeFront: () => string;
};

function must(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`基本功自检：${message}`);
}

const DAY = 86_400_000;

/**
 * Whether a piece of work finishes within a limit, taking the best of three tries. The limit is
 * there to catch work that grows with the square of its input; a stall of the whole machine (seen
 * here right after a change of commit, lasting seconds) must not read as that.
 */
function fastEnough(work: () => unknown, limitMs: number): boolean {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 3 && best >= limitMs; round += 1) {
    const start = Date.now();
    work();
    best = Math.min(best, Date.now() - start);
  }
  return best < limitMs;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function checkBasics(live: PrismaClient) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "athena-basics-check-"));
  let prisma: PrismaClient | null = null;
  try {
    // ── 1. 后门和窗户：分类、范围、优先级、两种系统的解析 ──
    must(scopeOf("0.0.0.0") === "all" && scopeOf("::") === "all" && scopeOf("*") === "all", "通配地址是所有接口");
    must(scopeOf("127.0.0.1") === "loopback" && scopeOf("::1") === "loopback" && scopeOf("127.0.0.53") === "loopback" && scopeOf("192.168.1.5") === "lan", "回环和网卡地址要分清");
    const ss = [
      'LISTEN 0      4096         0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=801,fd=3))',
      'LISTEN 0      4096            [::]:22            [::]:*    users:(("sshd",pid=801,fd=4))',
      'LISTEN 0      511        127.0.0.1:3777       0.0.0.0:*    users:(("next-server (v1",pid=4242,fd=22))',
      'LISTEN 0      511                *:5173             *:*    users:(("node",pid=77,fd=19))',
      'LISTEN 0      244          0.0.0.0:5432       0.0.0.0:*',
      'LISTEN 0      4096   127.0.0.53%lo:53         0.0.0.0:*',
      "not a socket line",
    ].join("\n");
    const tcp = parseSsProcesses(ss, "tcp");
    must(tcp.length === 6 && tcp[0].process === "sshd" && tcp[4].process === null && tcp[5].local === "127.0.0.53", "ss 的输出要解析出地址、端口和进程名，读不到进程名时留空");
    must(!JSON.stringify(tcp).includes("pid=") && tcp[2].process === "next-server (v1", "只留进程名，不留 pid 和命令行");
    const udp = parseSsProcesses('UNCONN 0 0 0.0.0.0:51820 0.0.0.0:* users:(("wg-quick",pid=9,fd=3))\nUNCONN 0 0 0.0.0.0:5353 0.0.0.0:*', "udp");
    must(udp.length === 2 && udp[0].port === 51820, "UDP 监听也能解析");
    const ranked = rankExposure([...tcp, udp[0]], 3777);
    const of = (port: number) => ranked.find((item) => item.port === port)!;
    must(ranked.filter((item) => item.port === 22).length === 1, "同一个服务的 IPv4 和 IPv6 监听只算一项");
    must(of(22).kind === "remote-access" && of(22).priority === 9 && of(5432).kind === "data-store" && of(5432).priority === 9, "对所有接口开放的远程登录和数据库排最前");
    must(of(5173).kind === "dev-server" && of(5173).priority === 6 && of(3777).kind === "athena" && of(3777).priority === 2 && of(53).priority === 1, "开发服务对外开放要留意；只听回环的排在后面");
    must(of(51820).kind === "remote-access" && ranked[0].priority >= ranked[ranked.length - 1].priority, "VPN 端口算远程接入；结果按优先级从高到低");
    must(kindOf({ proto: "tcp", port: 3030, local: "0.0.0.0", process: "node" }, null) === "dev-server", "没确认是 Athena 的端口不能标成 Athena 自己");
    must(kindOf({ proto: "tcp", port: 5173, local: "0.0.0.0", process: "MainThread" }, null) === "dev-server" && kindOf({ proto: "tcp", port: 50000, local: "0.0.0.0", process: "pt_main_thread" }, null) === "dev-server", "Node 24 和 Python 把主线程的名字报给 ss：照样认成开发服务");
    must(parseSsProcesses('LISTEN 0 511 *:5173 *:* users:(("MainThread",pid=1259,fd=22))', "tcp")[0].process === "MainThread" && !("pid" in parseSsProcesses('LISTEN 0 511 *:5173 *:* users:(("MainThread",pid=1259,fd=22))', "tcp")[0]), "解析结果里不带 pid");
    must(kindOf({ proto: "tcp", port: 11434, local: "0.0.0.0", process: "ollama" }, null) === "model-server" && kindOf({ proto: "tcp", port: 445, local: "0.0.0.0", process: null }, null) === "file-share", "模型服务和文件共享要认出来");
    const win = parseWindowsListeners('noise\nATHENA_EXPOSURE_JSON\n[{"proto":"tcp","local":"0.0.0.0","port":3389,"process":"svchost"},{"proto":"udp","local":"::","port":500,"process":"svchost"},{"proto":"tcp","local":"::","port":99999,"process":"x"},{"port":"bad"}]');
    must(win.length === 2 && win[0].port === 3389 && win[1].proto === "udp", "Windows 的输出要解析，坏行丢掉");
    must(parseWindowsListeners("ATHENA_EXPOSURE_JSON\nnot json").length === 0 && parseWindowsListeners("").length === 0, "解析不了时返回空，不抛错");
    const twoCards = rankExposure(
      [
        { proto: "tcp", port: 8080, local: "192.168.1.5", process: "node" },
        { proto: "tcp", port: 8080, local: "10.0.0.5", process: "node" },
        { proto: "tcp", port: 8080, local: "192.168.1.5", process: "node" },
        { proto: "tcp", port: 9000, local: "0.0.0.0", process: "node" },
        { proto: "tcp", port: 9000, local: "::", process: "node" },
      ],
      null,
    );
    must(twoCards.filter((item) => item.port === 8080).length === 2 && twoCards.filter((item) => item.port === 9000).length === 1, "同一端口开在两块网卡上是两项；通配的 IPv4 和 IPv6 是一项");
    must(gradeExposure(false, []) === "unknown" && gradeExposure(true, ranked) === "action" && gradeExposure(true, ranked.filter((item) => item.priority < 9)) === "attention" && gradeExposure(true, ranked.filter((item) => item.priority < 6)) === "ok", "盘点的评级跟着最高优先级走");

    // 回环网卡上的地址、IPv6 写法的 IPv4 地址
    must(scopeOf("10.255.255.254", new Set(["10.255.255.254"])) === "loopback" && scopeOf("10.255.255.254", new Set()) === "lan" && scopeOf("::ffff:0.0.0.0") === "all" && scopeOf("::ffff:127.0.0.1") === "loopback", "挂在回环网卡上的地址不算对外（WSL 的域名解析就在那里）；IPv6 写法的 IPv4 地址照样认得");
    const kind = (port: number, name: string | null) => kindOf({ proto: "tcp", port, local: "0.0.0.0", process: name }, null);
    must(kind(2222, "dropbear") === "remote-access" && kind(5904, "Xtigervnc") === "remote-access" && kind(5907, null) === "remote-access" && kind(7681, "ttyd") === "remote-access", "换了端口的远程登录程序按名字认；远程桌面（VNC）按端口段认");
    must(kind(5984, "beam.smp") === "data-store" && kind(4444, "ncat") === "other", "端口段里本来属于数据库的不改；不认识的名字归「其他」");
    const stranger = rankExposure([{ proto: "tcp", port: 4444, local: "0.0.0.0", process: "ncat" }], null, new Set());
    must(stranger[0].priority === 6 && rankExposure([{ proto: "tcp", port: 4444, local: "127.0.0.1", process: "ncat" }], null, new Set())[0].priority === 1, "对外开着、程序不在名单里：有名字也不按「没事」算");

    // 第三轮核查：进程有两个名字时用哪一个；转发端口的程序；Windows 自带的系统进程
    must(chooseName("xpra", "python3.12") === "xpra" && chooseName("MainThread", "node") === "node" && chooseName("myserver", "python3.12") === "myserver" && chooseName("worker", "nginx") === "nginx" && chooseName(null, "node") === "node" && chooseName("sshd", null) === "sshd", "系统显示的名字说得清是什么程序就用它；只是线程名时用可执行文件的名字；两个都说不清就留着显示的那个，不拿解释器的名字顶替");
    must(kind(14500, chooseName("xpra", "python3.12")) === "remote-access" && kind(8888, "jupyter-lab") === "remote-access", "用脚本启动的远程桌面不能被认成开发环境；带网页终端的 Jupyter 算远程接入");
    must(kind(2222, "docker-proxy") === "other" && kind(2375, "docker-proxy") === "admin-console", "只管转发端口的程序不叫管理接口；它后面是什么不知道，归「其他」。管理端口仍按端口认");
    must(isSystemProcess("svchost") && !isSystemProcess("frobd") && rankExposure([{ proto: "tcp", port: 49664, local: "0.0.0.0", process: "lsass" }], null, new Set())[0].priority === 3, "Windows 每台机器都在监听的系统进程不按「来历不明」算");
    const winList = parseWindowsListeners('noise\nATHENA_EXPOSURE_JSON\n[{"proto":"tcp","local":"0.0.0.0","port":3389,"process":"svchost"}]\nWARNING: something on the next line');
    must(winList.length === 1 && winList[0].port === 3389 && parseWindowsListeners("ATHENA_EXPOSURE_JSON\n").length === 0, "Windows 的列表后面多一行警告也读得出来；标记后面什么都没有就是没读到");

    // ── 2. 补丁：只读本机缓存和日志 ──
    const apt = parseAptUpgradable(
      ["Listing...", "libssl3/jammy-updates,jammy-security 3.0.2-0ubuntu1.20 amd64 [upgradable from: 3.0.2-0ubuntu1.19]", "vim/jammy-updates 2:8.2.3995-1ubuntu2.24 amd64 [upgradable from: 2:8.2.3995-1ubuntu2.23]", "base-files/bookworm-security 12.4 amd64 [upgradable from: 12.3]", "WARNING: apt does not have a stable CLI interface."].join("\n"),
    );
    must(apt.pending === 3 && apt.security === 2 && apt.securityNames.join() === "libssl3=3.0.2-0ubuntu1.19,base-files=12.3", "待装更新和其中的安全更新要数对；安全更新按「包名=现在装着的版本」记");
    must(parseDpkgLastChange("2026-11-01 06:25:13 status installed man-db:amd64 2.10\n2026-11-10 06:25:14 upgrade libssl3:amd64 3.0.2-19 3.0.2-20\n2026-11-12 08:00:00 configure libssl3:amd64 3.0.2-20 <none>") === "2026-11-10T06:25:14", "最后一次升级的时间取 upgrade 或 install 行");
    must(parseDpkgLastChange("nothing here") === null, "日志里没有升级记录就是不知道");
    must(parseDpkgLastChange("2026-08-19 06:25:14 upgrade libssl3:amd64 3.0.2-19 3.0.2-20\n2026-11-16 09:00:01 install htop:amd64 <none> 3.2.1") === "2026-08-19T06:25:14", "新装一个软件不算打补丁：不然三个月没更新会被说成「昨天刚更新」");
    must(!parseAutoUpgrades('// APT::Periodic::Unattended-Upgrade "1";') && !parseAutoUpgrades('# APT::Periodic::Unattended-Upgrade "1";') && !parseAutoUpgrades('/* APT::Periodic::Unattended-Upgrade "1"; */') && !parseAutoUpgrades('APT::Periodic::Unattended-Upgrade "1";\nAPT::Periodic::Unattended-Upgrade "0";') && parseAutoUpgrades('APT::Periodic::Unattended-Upgrade "0";\nAPT::Periodic::Unattended-Upgrade "1";'), "自动更新的开关：注释掉的不算，后写的那一行说了算");
    must(parseAutoUpgrades('APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";') && !parseAutoUpgrades('APT::Periodic::Unattended-Upgrade "0";'), "自动更新的开关要读对");
    const winPatch = parseWindowsPatch('ATHENA_PATCH_JSON\n{"last":"2026-11-12T00:00:00.0000000Z","pending":3,"reboot":true,"auto":true}');
    must(winPatch.pending === 3 && winPatch.reboot === true && winPatch.last?.startsWith("2026-11-12"), "Windows 的补丁读数要解析");
    const winIds = parseWindowsPatch('ATHENA_PATCH_JSON\n{"last":null,"pending":2,"reboot":false,"auto":true,"ids":["0f6d2b1a-3c4e-4f5a-9b8c-7d6e5f4a3b2c","1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d"]}');
    must(winIds.ids?.length === 2 && parseWindowsPatch('ATHENA_PATCH_JSON\n{"pending":2,"ids":["x y","<b>"]}').ids === null && parseWindowsPatch('ATHENA_PATCH_JSON\n{"pending":1,"ids":"0f6d2b1a-3c4e-4f5a-9b8c-7d6e5f4a3b2c"}').ids?.length === 1, "Windows 的更新编号要取出来；不像编号的不要，数目对不上就当没读到");
    must(parseWindowsPatch("garbage").pending === null && parseWindowsPatch('ATHENA_PATCH_JSON\n{"pending":-1,"last":"not a date"}').last === null, "解析不了的字段是不知道，不是零");
    const now = Date.parse("2026-11-16T12:00:00Z");
    must(daysBetween("2026-11-10T12:00:00Z", now) === 6 && daysBetween(null, now) === null && daysBetween("x", now) === null, "天数要算对");
    const base: PatchReading = { source: "apt", pending: 0, pendingSecurity: 0, lastPatchedAt: null, daysSincePatch: 3, indexAgeDays: 1, autoUpdate: true, rebootPending: false, note: "" };
    must(gradePatch(base) === "ok" && gradePatch({ ...base, pending: 4 }) === "attention" && gradePatch({ ...base, daysSincePatch: 40 }) === "attention", "有更新在等或一个多月没更新：留意");
    must(gradePatch({ ...base, daysSincePatch: 61 }) === "action" && gradePatch({ ...base, pendingSecurity: 2, pending: 2, daysSincePatch: 36 }) === "action", "两个月没更新，或有安全更新压了一个多月：要处理");
    must(gradePatch({ ...base, indexAgeDays: 30 }) === "attention" && gradePatch({ ...base, autoUpdate: false }) === "attention" && gradePatch({ ...base, rebootPending: true }) === "attention", "索引太旧时「没有更新在等」不可信；自动更新没开、等重启也要提");
    must(gradePatch({ ...base, source: "none" }) === "unknown" && gradePatch({ ...base, pending: null, daysSincePatch: null }) === "unknown", "读不到就说读不到");
    const pendingFile = path.join(tmp, "pending", "patch-pending.json");
    must((await notePending(pendingFile, null, now)) === null && (await notePending(pendingFile, false, now)) === null, "没有更新在等，或者读不到，就不计时");
    must((await notePending(pendingFile, true, now)) === 0 && (await notePending(pendingFile, true, now + 15 * DAY)) === 15, "从第一次看到更新在等开始计时");
    must(gradePatch({ ...base, pending: 2, pendingSecurity: 2, pendingDays: 15 }) === "action" && gradePatch({ ...base, pending: 2, pendingSecurity: 2, pendingDays: 14 }) === "attention", "安全更新等了超过十四天：要处理");
    must((await notePending(pendingFile, false, now + 16 * DAY)) === null && (await notePending(pendingFile, true, now + 20 * DAY)) === 0, "装完就清零，下次重新计时");
    // 每个更新从第一次看到它算起；装了别的东西不影响；装完了就忘掉
    const clockFile = path.join(tmp, "pending", "clock.json");
    must((await notePending(clockFile, ["libssl3", "base-files"], now)) === 0, "第一次看到：零天");
    must((await notePending(clockFile, ["libssl3", "base-files"], now + 10 * DAY)) === 10 && (await notePending(clockFile, ["libssl3", "base-files", "curl"], now + 25 * DAY)) === 25, "期间装了不相干的软件、又多出一个更新：最老的那个照常累计，不会被清零");
    must((await notePending(clockFile, ["curl"], now + 26 * DAY)) === 1, "老的两个装掉了：剩下的那个从它自己第一次被看到算起");
    must((await notePending(clockFile, [], now + 27 * DAY)) === null && JSON.parse(await readFile(clockFile, "utf8")).seen !== undefined && Object.keys(JSON.parse(await readFile(clockFile, "utf8")).seen).length === 0, "都装完了：清空，文件里不留旧的起点");
    must((await notePending(clockFile, ["zlib1g"], now + 90 * DAY)) === 0, "很久以后新出现的更新：从零天算起，不会算成等了几十天");
    const sinceFile = path.join(tmp, "pending", "since.json");
    await notePending(sinceFile, true, now);
    await notePending(sinceFile, false, now + 5 * DAY);
    must((JSON.parse(await readFile(sinceFile, "utf8")) as { since: number | null }).since === null && (await notePending(sinceFile, true, now + 70 * DAY)) === 0, "读不到名字时用一个总的起点；没有更新在等的时候，起点要清掉并写回文件");
    // 同一个包装过一次、后来又出了新的安全更新：名字里带着现在装着的版本，所以是新的一项
    const versionFile = path.join(tmp, "pending", "versions.json");
    await notePending(versionFile, ["openssl=3.0.1"], now);
    must((await notePending(versionFile, ["openssl=3.0.2"], now + 16 * DAY)) === 0 && (await notePending(versionFile, ["openssl=3.0.2"], now + 20 * DAY)) === 4, "装过一次之后同一个包又有新的安全更新：从新的这次算起，不接着上一次的");
    // 读得到名字和读不到名字之间来回切换：已经记下的起点不丢
    const switchFile = path.join(tmp, "pending", "switch.json");
    await notePending(switchFile, true, now);
    must((await notePending(switchFile, ["0f6d2b1a"], now + 20 * DAY)) === 20 && (await notePending(switchFile, true, now + 22 * DAY)) === 22, "两种计时方式之间切换：等了多久不会掉回零");
    must(gradePatch({ ...base, pending: null, pendingSecurity: null, daysSincePatch: 3 }) === "unknown", "待装更新读不到，不能当成没有");
    must(gradePatch({ ...base, pending: null, pendingSecurity: null, daysSincePatch: 3 }) === "unknown", "待装更新读不到，不能当成没有");

    // ── 3. 凭据：只报名字，值只在内存里比对 ──
    const env = parseEnv('DATABASE_URL="file:./dev.db"\n# ZAI_API_KEY=\nZAI_API_KEY=sk-test-0123456789abcdef\nexport HF_TOKEN = \'hf_value_abcdefghijkl\'\nEMPTY_SECRET=\nNEXT_PUBLIC_MAP_KEY=pk-123\nATHENA_PORT=3777');
    must(env.ZAI_API_KEY === "sk-test-0123456789abcdef" && env.HF_TOKEN === "hf_value_abcdefghijkl" && env.ATHENA_PORT === "3777", ".env 要解析出值（含 export 和引号）");
    const commented = parseEnv('A_KEY=abc123 # note\nB_KEY="x # y" # z\nC_KEY=plain');
    must(commented.A_KEY === "abc123" && commented.B_KEY === "x # y" && commented.C_KEY === "plain", "行尾的注释不算进值里；引号里的 # 照留");
    const dotenvLike = parseEnv('D_KEY=abc#def\nE_KEY= # fill in later, at least 12 chars\nF_KEY="a" # "b"');
    must(dotenvLike.D_KEY === "abc" && dotenvLike.E_KEY === "" && dotenvLike.F_KEY === "a" && secretNames(dotenvLike).join() === "D_KEY,F_KEY", "和应用读 .env 的规则一致：只有注释的一行是空值，不算密钥");
    must(secretNames(env).join() === "HF_TOKEN,NEXT_PUBLIC_MAP_KEY,ZAI_API_KEY" && publicSecretNames(env).join() === "NEXT_PUBLIC_MAP_KEY", "有值的密钥名要列出，空值不算；会进网页的前缀要点名");
    must(gitIgnoresEnv("node_modules\n.env\n") && gitIgnoresEnv(".env*\n!.env.example") && !gitIgnoresEnv("node_modules\n.env.local\n"), ".gitignore 有没有忽略 .env 要看对");
    must(!gitIgnores(".env\n", ".env.local") && gitIgnores(".env*\n", ".env.local") && gitIgnores(".env\n.env.*.local\n", ".env.development.local") && !gitIgnores(".env*\n!.env.example\n", ".env.example") && !gitIgnores("# .env.local\nconfig/.env.local\n", ".env.local"), "只写 .env 管不到 .env.local；通配和「!」取回都按 git 的规则算");
    const likeNext = parseEnv('MY.KEY-NAME=abc\nYAML_KEY: value\nTICK_KEY=`back tick`\nMULTI_KEY="line1\\nline2"\nLONG_KEY="first\nsecond"\nexport  SPACED_KEY =  padded  \n');
    must(likeNext["MY.KEY-NAME"] === "abc" && likeNext.YAML_KEY === "value" && likeNext.TICK_KEY === "back tick" && likeNext.MULTI_KEY === "line1\nline2" && likeNext.LONG_KEY === "first\nsecond" && likeNext.SPACED_KEY === "padded", "Next 会读进去的写法都要读到：名字里的点和横线、冒号、反引号、跨行的引号");
    const credRoot = path.join(tmp, "cred");
    await mkdir(path.join(credRoot, ".next", "static", "chunks"), { recursive: true });
    await writeFile(path.join(credRoot, ".next", "static", "chunks", "main.js"), 'console.log("ok");const k="hf_value_abcdefghijkl";', "utf8");
    must((await findBundleLeaks(credRoot, env, ["ZAI_API_KEY", "HF_TOKEN"])).join() === "HF_TOKEN", "出现在网页文件里的密钥要查出来，没出现的不报");
    await writeFile(path.join(credRoot, ".env"), "ZAI_API_KEY=sk-test-0123456789abcdef\n", "utf8");
    await writeFile(path.join(credRoot, ".gitignore"), ".env\n", "utf8");
    if (process.platform !== "win32") {
      await chmod(path.join(credRoot, ".env"), 0o644);
      const loose = await readCredentials(credRoot);
      must(loose.looseMode === true && loose.grade === "action" && /chmod 600/.test(loose.note), "别的账户读得到 .env：要处理");
      await chmod(path.join(credRoot, ".env"), 0o600);
    }
    const tidy = await readCredentials(credRoot);
    must(tidy.secrets.join() === "ZAI_API_KEY" && tidy.grade === "ok" && !tidy.note.includes("sk-test") && !JSON.stringify(tidy).includes("sk-test"), "读数里只能有密钥的名字，不能有值");
    const old = await readCredentials(credRoot, Date.now() + 120 * DAY);
    must(old.grade === "attention" && /没有改过/.test(old.note), "九十天没换的密钥要提醒");
    must(gradeCredentials({ envFile: true, secrets: ["A_KEY"], ageDays: 1, looseMode: false, publicNames: [], bundleLeaks: ["A_KEY"], sourceHits: [], ignoredByGit: true }) === "action", "密钥进了网页：要处理");
    // 源码里的密钥样子的字符串：样例在这里拼出来，免得这个文件自己被扫到
    const fakeToken = `${"gh"}p_${"A1b2C3d4E5".repeat(4).slice(0, 36)}`;
    const fakePem = `-----BEGIN ${"RSA"} PRIVATE KEY-----`;
    const scanned = scanText("src/x.ts", [`const ok = "sk-test-0123456789abcdef";`, `const token = "${fakeToken}";`, "const name = process.env.ZAI_API_KEY;", fakePem, `aws = "AKIA${"ABCDEFGHIJKLMNOP"}"`].join("\n"));
    must(scanned.length === 3 && scanned[0].line === 2 && scanned[0].kind === "GitHub 令牌" && scanned[1].kind === "私钥" && scanned[2].kind === "AWS 访问密钥", "只认密钥的固定形状；变量名和测试用的短串不算");
    must(!JSON.stringify(scanned).includes(fakeToken), "扫描结果里只有位置和类型，没有字符串本身");
    await mkdir(path.join(credRoot, "src", "lib"), { recursive: true });
    await mkdir(path.join(credRoot, "node_modules", "pkg"), { recursive: true });
    await writeFile(path.join(credRoot, "src", "lib", "client.ts"), `export const t = "${fakeToken}";\n`, "utf8");
    await writeFile(path.join(credRoot, "node_modules", "pkg", "index.js"), `module.exports = "${fakeToken}";\n`, "utf8");
    const hits = await scanSourceSecrets(credRoot);
    must(hits.length === 1 && hits[0].file === "src/lib/client.ts" && hits[0].line === 1, "扫源码目录，不扫依赖目录");
    const leaky = await readCredentials(credRoot);
    must(leaky.grade === "action" && /src\/lib\/client\.ts:1/.test(leaky.note) && !leaky.note.includes(fakeToken), "源码里有密钥样子的字符串：要处理，并指出位置");
    await rm(path.join(credRoot, "src"), { recursive: true });
    must((await scanSourceSecrets(process.cwd())).length === 0, "本仓库的源码里不能有密钥样子的字符串");
    must((await readCredentials(path.join(tmp, "nowhere"))).grade === "ok", "没有 .env 就没有可泄露的");
    if (process.platform !== "win32") {
      const linkedRoot = path.join(tmp, "cred-linked");
      await mkdir(linkedRoot);
      await writeFile(path.join(tmp, "elsewhere.env"), "ZAI_API_KEY=sk-test-0123456789abcdef\n", "utf8");
      await symlink(path.join(tmp, "elsewhere.env"), path.join(linkedRoot, ".env"));
      const linked = await readCredentials(linkedRoot);
      must(linked.grade === "unknown" && /是一个链接/.test(linked.note) && !/没有 \.env 文件/.test(linked.note) && !JSON.stringify(linked).includes("sk-test"), "链接形式的 .env：说没检查，不说「没有 .env」，也不跟着去读");
    }
    // Next 还会读 .env.local 和按模式分的几个文件
    const localRoot = path.join(tmp, "cred-local");
    await mkdir(localRoot);
    await writeFile(path.join(localRoot, ".env"), "ATHENA_PORT=3777\n", "utf8");
    await writeFile(path.join(localRoot, ".env.local"), "OPENAI_API_KEY=sk-test-0123456789abcdef\n", "utf8");
    await writeFile(path.join(localRoot, ".gitignore"), ".env\n", "utf8");
    if (process.platform !== "win32") await chmod(path.join(localRoot, ".env.local"), 0o600);
    const local = await readCredentials(localRoot);
    must(local.secrets.join() === "OPENAI_API_KEY" && local.files.join() === ".env,.env.local" && local.grade === "action" && /没有忽略 \.env\.local/.test(local.note), ".env.local 里的密钥也要读到；.gitignore 只写了 .env 管不到它");
    await writeFile(path.join(localRoot, ".gitignore"), ".env*\n!.env.example\n", "utf8");
    const localFine = await readCredentials(localRoot);
    must(localFine.grade === "ok" && /\.env\.local 里有 1 个密钥/.test(localFine.note) && !JSON.stringify(localFine).includes("sk-test"), "忽略规则写对了就是好；说得出密钥在哪个文件里，值不出现");
    if (process.platform !== "win32") {
      await chmod(path.join(localRoot, ".env.local"), 0o644);
      must(/\.env\.local 能被这台电脑上的其他账户读到/.test((await readCredentials(localRoot)).note), "哪个文件别人读得到，点名");
      await chmod(path.join(localRoot, ".env.local"), 0o600);
    }
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      await chmod(path.join(localRoot, ".env.local"), 0o000);
      const shut = await readCredentials(localRoot);
      must(shut.grade === "unknown" && /\.env\.local 在那里，但这个账户读不了它/.test(shut.note) && shut.secrets.length === 0, "文件在、但读不了：说没检查，不说「没有填任何密钥」就完事");
      await chmod(path.join(localRoot, ".env.local"), 0o600);
    }
    // 值里有 $：Next 会把它当变量替换，终端里比不了
    await writeFile(path.join(localRoot, ".env.local"), "DB_PASSWORD=pa$HOME-0123456789\n", "utf8");
    const dollar = await readCredentials(localRoot);
    must(dollar.grade === "unknown" && /值里有 \$/.test(dollar.note) && !/没有进网页，/.test(dollar.note), "值里有 $：没比对就说没比对，不说「没有进网页」");
    await mkdir(path.join(localRoot, ".next", "static"), { recursive: true });
    await writeFile(path.join(localRoot, ".next", "static", "a.js"), 'const leaked="pa/home/x-0123456789";', "utf8");
    const held = await readCredentials(localRoot, Date.now(), { DB_PASSWORD: "pa/home/x-0123456789" });
    must(held.grade === "action" && held.bundleLeaks.join() === "DB_PASSWORD" && !JSON.stringify(held).includes("pa/home"), "服务自己做体检时，用它实际拿到的值去比");
    // 第三轮核查：git 自己怎么说；短的值；带登录信息的地址；很多空行
    const gitRoot = path.join(tmp, "cred-git");
    await mkdir(path.join(gitRoot, ".next", "static"), { recursive: true });
    await writeFile(path.join(gitRoot, ".env"), "TRACKED_API_KEY=sk-test-0123456789abcdef\n", "utf8");
    await writeFile(path.join(gitRoot, ".gitignore"), ".env\n", "utf8");
    if (process.platform !== "win32") await chmod(path.join(gitRoot, ".env"), 0o600);
    const facts = (value: GitFacts) => async () => value;
    const committed = await readCredentials(gitRoot, Date.now(), undefined, facts({ repo: true, ignored: [], tracked: [".env"] }));
    must(committed.grade === "action" && committed.ignoredByGit === false && /已经被 git 跟踪/.test(committed.note) && /git rm --cached \.env/.test(committed.note), "提交过的 .env：.gitignore 里写了也没用，要说出来");
    const ignoredByGit = await readCredentials(gitRoot, Date.now(), undefined, facts({ repo: true, ignored: [".env"], tracked: [] }));
    must(ignoredByGit.grade === "ok" && ignoredByGit.ignoredByGit === true, "git 说忽略了、也没跟踪：好");
    const notIgnored = await readCredentials(gitRoot, Date.now(), undefined, facts({ repo: true, ignored: [], tracked: [] }));
    must(notIgnored.grade === "action" && /git 没有忽略 \.env/.test(notIgnored.note), "是仓库、git 说没忽略：以 git 说的为准，不看 .gitignore 的文字");
    must((await readCredentials(gitRoot, Date.now(), undefined, facts(null))).grade === "ok" && (await readCredentials(gitRoot, Date.now(), undefined, facts({ repo: false, ignored: [], tracked: [] }))).grade === "ok", "问不到 git、或者不是仓库：退回去读 .gitignore 的文字");
    must(!gitIgnores("  .env\n", ".env") && gitIgnores(".env  \n", ".env") && gitIgnores("**/.env\n", ".env") && gitIgnores("/**/.env*\n", ".env.local") && gitIgnores(".env.[dl]*\n", ".env.local") && !gitIgnores(".env.[dl]*\n", ".env.production") && gitIgnores("\\.env\n", ".env") && !gitIgnores("config/.env\n", ".env"), "读 .gitignore 文字时和 git 一样：前面的空格算名字的一部分，后面的不算；认得 **/、方括号和反斜杠");
    await writeFile(path.join(gitRoot, ".env"), "ADMIN_PASSWORD=shortpw01\nPIN_SECRET=1234\nDATABASE_URL=postgres://app:hunter2hunter2@db.internal/app\n", "utf8");
    await writeFile(path.join(gitRoot, ".next", "static", "page.js"), 'var p="shortpw01";', "utf8");
    const shortOnes = await readCredentials(gitRoot, Date.now(), undefined, facts({ repo: true, ignored: [".env"], tracked: [] }));
    must(shortOnes.bundleLeaks.join() === "ADMIN_PASSWORD" && shortOnes.grade === "action" && shortOnes.secrets.join() === "ADMIN_PASSWORD,DATABASE_URL,PIN_SECRET" && !JSON.stringify(shortOnes).includes("hunter2") && !JSON.stringify(shortOnes).includes("shortpw01"), "不到十二个字符的值：带着引号去找；地址里夹着口令的设置也算密钥；值不出现在读数里");
    await writeFile(path.join(gitRoot, ".next", "static", "page.js"), 'var q="nothing here";', "utf8");
    const tooShort = await readCredentials(gitRoot, Date.now(), undefined, facts({ repo: true, ignored: [".env"], tracked: [] }));
    must(tooShort.grade === "unknown" && /PIN_SECRET 的值不到 6 个字符/.test(tooShort.note), "太短、没法比对的值：说没比，不说「没有进网页」就算好");
    const manyBlank = `${"\n".repeat(200000)}K_KEY=v\n${"   \n".repeat(100000)}# c\n`;
    must(parseEnv(manyBlank).K_KEY === "v" && fastEnough(() => parseEnv(manyBlank), 3000), "几十万行空行的设置文件也要很快读完");

    // ── 4. 次数限制：滑动窗口，用假时钟测 ──
    const { classify, createLimiter, describeFront, LIMITS } = limiterModule;
    must(classify("GET", "/").length === 0 && classify("GET", "/api/status").join() === "api" && classify("POST", "/api/bot").join() === "api,write", "页面不计数；接口计数；写入另计");
    must(classify("POST", "/api/kill").join() === "sensitive" && classify("POST", "/api/governance").join() === "sensitive" && classify("GET", "/api/kill").join() === "api" && classify("POST", "/api/killer").join() === "api,write", "松开杀开关和治理的写入走单独的名额");
    must(classify("POST", "/api/kill/nope").join() === "api,write" && classify("POST", "/api/governance/anything").join() === "api,write", "控制路由按原样匹配：编出来的子路径不占控制名额");
    must(classify("POST", "/os").join() === "sensitive" && classify("POST", "/modules/ransom-shell").join() === "sensitive" && classify("POST", "/").join() === "sensitive", "页面上的按钮（发到页面路径的写入）走控制名额，脚本加载前的原生表单也一样");
    must(classify("POST", "/_next/anything").join() === "write" && classify("POST", "/__nextjs_original-stack-frames").join() === "write" && classify("GET", "/os").length === 0, "Next 自己的开发端点不是页面，照旧算普通写入；打开页面不计数");
    must(classify("POST", "/api/kill/on").length === 0 && classify("POST", "/api/kill/on/").length === 0 && classify("GET", "/api/kill/on").join() === "api", "按下杀开关不计数");
    const limiter = createLimiter();
    let clock = 1_000_000;
    let allowed = 0;
    let refusal: { ok: boolean; limited: string | null; retryAfterSec: number } | null = null;
    for (let i = 0; i < LIMITS.sensitive.max + 5; i += 1) {
      const verdict = limiter.check("POST", "/api/kill", "127.0.0.1", (clock += 100));
      if (verdict.ok) allowed += 1;
      else refusal = verdict;
    }
    must(allowed === LIMITS.sensitive.max && refusal?.limited === "sensitive" && refusal.retryAfterSec > 0 && refusal.retryAfterSec <= 60, "一分钟内超过上限的请求被拒，并告诉对方等多久");
    must(limiter.check("POST", "/api/bot", "127.0.0.1", clock).ok, "一类满了不连累别的类");
    must(limiter.check("POST", "/api/kill", "127.0.0.2", clock).ok, "按来源分开计数");
    must(limiter.check("POST", "/api/kill", "127.0.0.1", clock + 61_000).ok, "窗口过去就恢复：被拒的请求不占名额");
    const burst = createLimiter();
    let writes = 0;
    for (let i = 0; i < 200; i += 1) if (burst.check("POST", "/api/bot", "c", 5_000_000 + i).ok) writes += 1;
    must(writes === LIMITS.write.max, "写入的上限生效");
    // 别的名额全用完的时候，杀开关还按得下去
    const flooded = createLimiter();
    for (let i = 0; i < LIMITS.api.max + 50; i += 1) flooded.check("GET", "/api/status", "c", 7_000_000 + i);
    for (let i = 0; i < LIMITS.write.max + 50; i += 1) flooded.check("POST", "/_next/x", "c", 7_001_000 + i);
    must(!flooded.check("GET", "/api/status", "c", 7_002_000).ok && !flooded.check("POST", "/api/bot", "c", 7_002_000).ok && !flooded.check("POST", "/_next/x", "c", 7_002_000).ok, "接口和写入的名额都满了");
    must(flooded.check("POST", "/api/kill", "c", 7_002_000).ok && flooded.check("POST", "/api/governance", "c", 7_002_000).ok && flooded.check("POST", "/os", "c", 7_002_000).ok, "名额全满的时候，控制按钮照样进得来");
    for (let i = 0; i < LIMITS.sensitive.max + 20; i += 1) flooded.check("POST", "/api/kill", "c", 7_003_000 + i);
    must(!flooded.check("POST", "/api/kill", "c", 7_004_000).ok && !flooded.check("POST", "/os", "c", 7_004_000).ok, "控制名额自己也有上限");
    let presses = 0;
    for (let i = 0; i < 500; i += 1) if (flooded.check("POST", "/api/kill/on", "c", 7_004_000 + i).ok) presses += 1;
    must(presses === 500, "所有名额都满了，按下杀开关也从不被拒");
    const front = parseFront(describeFront());
    must(front?.guard === true && /写入每分钟 120 次/.test(front.limits ?? "") && /松开杀开关、治理和页面上的按钮单独计数、每分钟 60 次/.test(front.limits ?? "") && parseFront(null) === null && parseFront("something")?.limits === null, "前置守卫的自述能被体检读懂");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const serve = require("./serve.cjs") as {
      isInternal: (req: { headers: Record<string, string> }) => boolean;
      isCrossSite: (req: { headers: Record<string, string> }) => boolean;
      refusedCrossSite: (req: { method?: string; headers: Record<string, string> }, pathname: string) => boolean;
      callerKey: (address: unknown) => string;
      pathOf: (target: unknown) => string | null;
      INTERNAL_HEADER: string;
    };
    must(serve.callerKey("127.0.0.1") === "loopback" && serve.callerKey("::1") === "loopback" && serve.callerKey("::ffff:127.0.0.1") === "loopback" && serve.callerKey("127.0.0.9") === "loopback" && serve.callerKey("192.168.1.20") === "192.168.1.20", "本机的几种回环写法算同一个来源，别的地址各算各的");
    must(serve.pathOf("/api/status?x=1") === "/api/status" && serve.pathOf("http://host/api/status") === "/api/status" && serve.pathOf("//api/status") === "/api/status" && serve.pathOf("/api/../api/kill") === "/api/kill" && serve.pathOf("/%61pi/status") === "/api/status" && serve.pathOf("/os") === "/os" && serve.pathOf("*") === null, "请求里的路径不管怎么写（整条地址、双斜杠、点段、百分号），都读成应用最后看到的那个，接口请求躲不开计数");
    must(!serve.isInternal({ headers: {} }) && !serve.isInternal({ headers: { [serve.INTERNAL_HEADER]: "guess" } }) && !serve.isInternal({ headers: { [serve.INTERNAL_HEADER]: "0".repeat(48) } }), "别人猜不中服务自己的值守令牌，所以免限额的只有服务自己");
    const own = { host: "127.0.0.1:3777" };
    must(!serve.isCrossSite({ headers: own }) && !serve.isCrossSite({ headers: { ...own, "sec-fetch-site": "same-origin", origin: "http://127.0.0.1:3777" } }) && !serve.isCrossSite({ headers: { ...own, "sec-fetch-site": "none" } }), "本机工具和 Athena 自己的页面不算跨站");
    must(serve.isCrossSite({ headers: { ...own, "sec-fetch-site": "cross-site" } }) && serve.isCrossSite({ headers: { ...own, "sec-fetch-site": "same-site" } }) && serve.isCrossSite({ headers: { ...own, origin: "http://127.0.0.1:5173" } }) && serve.isCrossSite({ headers: { ...own, origin: "https://example.com" } }) && serve.isCrossSite({ headers: { ...own, origin: "null" } }), "别的站点、别的端口、读不懂的来源都算跨站");
    const foreign = { ...own, "sec-fetch-site": "cross-site", origin: "https://example.com" };
    must(serve.refusedCrossSite({ method: "GET", headers: foreign }, "/api/status") && serve.refusedCrossSite({ method: "POST", headers: foreign }, "/api/bot") && serve.refusedCrossSite({ method: "POST", headers: foreign }, "/os"), "跨站打接口、跨站写入：在门口拒掉，不占次数名额");
    must(!serve.refusedCrossSite({ method: "GET", headers: foreign }, "/") && !serve.refusedCrossSite({ method: "GET", headers: foreign }, "/basics") && !serve.refusedCrossSite({ method: "POST", headers: own }, "/api/bot") && !serve.refusedCrossSite({ method: "POST", headers: { ...own, "sec-fetch-site": "same-origin", origin: "http://127.0.0.1:3777" } }, "/api/kill"), "从别处点链接打开页面可以；自己页面的写入可以");

    // ── 5. 远程登录 ──
    must(parseSshd("PasswordAuthentication no\nPermitRootLogin no\n").password === false, "关了口令登录要读出来");
    must(parseSshd("# PasswordAuthentication no\n").password === true, "注释掉的行不算，OpenSSH 默认允许口令");
    must(parseSshd("PasswordAuthentication no\nPasswordAuthentication yes\n").password === false, "同一个关键字以先出现的为准");
    must(parseSshd("PermitRootLogin yes\nMatch User backup\n  PasswordAuthentication no\n").root === true && parseSshd("Match User x\nPasswordAuthentication no").password === true, "Match 块里的设置不当成全局设置");
    must(parseSshdFiles(["Match User bob\n  X11Forwarding no\n", "PasswordAuthentication no\n"]).password === false, "前一个文件里的 Match 块到文件末尾为止，挡不住后面文件里的设置");
    must(parseSshd("PasswordAuthentication no\nUsePAM yes\n").password === true && parseSshd("PasswordAuthentication no\nUsePAM yes\nKbdInteractiveAuthentication no\n").password === false, "关了口令登录但键盘交互（PAM）还开着：口令照样进得来");
    must(parseSshd("AuthenticationMethods publickey,keyboard-interactive\nUsePAM yes\n").password === false && parseSshd("AuthenticationMethods publickey,password\n").password === false && parseSshd("AuthenticationMethods publickey password\n").password === true, "要求「密钥加第二样」不算只凭口令；口令单独列为一种才算");
    const sshHome = path.join(tmp, "sshd");
    await mkdir(path.join(sshHome, "sshd_config.d"), { recursive: true });
    await writeFile(path.join(sshHome, "sshd_config"), "Include /etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication no\n", "utf8");
    await writeFile(path.join(sshHome, "sshd_config.d", "50-cloud-init.conf"), "PasswordAuthentication yes\n", "utf8");
    await writeFile(path.join(sshHome, "sshd_config.d", "60-cloudimg-settings.conf"), "PasswordAuthentication no\n", "utf8");
    must((await readSshd(sshHome)).password === true, "按 sshd 的顺序读：先出现的那个文件说了算");
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      await chmod(path.join(sshHome, "sshd_config.d", "50-cloud-init.conf"), 0o000);
      must((await readSshd(sshHome)).password === null, "有一个配置片段读不到：说读不到，不猜「只用密钥」");
      await chmod(path.join(sshHome, "sshd_config.d", "50-cloud-init.conf"), 0o600);
    }
    await writeFile(path.join(sshHome, "sshd_config"), "PasswordAuthentication no\n", "utf8");
    must((await readSshd(sshHome)).password === false && (await readSshd(path.join(tmp, "no-sshd-here"))).password === null, "主配置没有 Include 就不看片段；主配置读不到就是读不到");
    const again = parseSshd("PasswordAuthentication no\nKbdInteractiveAuthentication no\nMatch Address 192.168.0.0/16\n  PasswordAuthentication yes\n");
    must(again.password === false && again.forSome === true && parseSshd("PasswordAuthentication no\nMatch User backup\n  X11Forwarding no\n").forSome === false, "Match 块里重新打开口令登录：对所有人不算，但要单独指出来");
    must(parseSshd('PasswordAuthentication "no"\n').password === false && parseSshd("PasswordAuthentication=no\n").password === false, "带引号、带等号的写法也读得对");
    await writeFile(path.join(sshHome, "sshd_config"), "Include /etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication no\n", "utf8");
    await writeFile(path.join(sshHome, "sshd_config.d", ".hidden.conf"), "PasswordAuthentication yes\n", "utf8");
    await writeFile(path.join(sshHome, "sshd_config.d", "50-cloud-init.conf"), "# nothing here\n", "utf8");
    must((await readSshd(sshHome)).password === false, "以点开头的片段 sshd 不读，Athena 也不读");
    await writeFile(path.join(sshHome, "sshd_config.d", "70-more.conf"), "Include /etc/ssh/extra/*.conf\n", "utf8");
    must((await readSshd(sshHome)).password === null, "片段里还有别的 Include：没跟进去，就说读不到");
    await unlink(path.join(sshHome, "sshd_config.d", "70-more.conf"));
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      await chmod(path.join(sshHome, "sshd_config.d"), 0o000);
      must((await readSshd(sshHome)).password === null, "放片段的文件夹打不开：说读不到，不当成空的");
      await chmod(path.join(sshHome, "sshd_config.d"), 0o755);
    }
    await writeFile(path.join(sshHome, "sshd_config"), "PasswordAuthentication no\n", "utf8");
    // sshd 配置的另外几种写法：都不能读成「只用密钥」
    await writeFile(path.join(sshHome, "sshd_config.d", "50-cloud-init.conf"), "PasswordAuthentication yes\n", "utf8");
    await writeFile(path.join(sshHome, "sshd_config"), "Include=/etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication no\n", "utf8");
    must((await readSshd(sshHome)).password === true, "「Include=路径」的写法也要跟进去读");
    await writeFile(path.join(sshHome, "sshd_config"), "Include /etc/ssh/other.conf /etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication no\n", "utf8");
    must((await readSshd(sshHome)).password === null, "一行 Include 写了几个路径：没全读到，就说读不到");
    await writeFile(path.join(sshHome, "sshd_config"), "Include /opt/x/sshd_config.d/*.conf\nPasswordAuthentication no\n", "utf8");
    must((await readSshd(sshHome)).password === null, "Include 指向别的文件夹：不拿旁边的文件夹顶替");
    await writeFile(path.join(sshHome, "sshd_config"), "Match User bob\nInclude /etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication no\n", "utf8");
    must((await readSshd(sshHome)).password === null, "Include 写在 Match 块里：那些设置只对一部分人有效，不当成全局");
    await writeFile(path.join(sshHome, "sshd_config"), "Include sshd_config.d/*.conf\nPasswordAuthentication no\n", "utf8");
    must((await readSshd(sshHome)).password === true, "相对路径的写法指的也是旁边那个文件夹");
    await writeFile(path.join(sshHome, "sshd_config.d", "50-cloud-init.conf"), "# nothing here\n", "utf8");
    await writeFile(path.join(sshHome, "sshd_config"), "PasswordAuthentication no\n", "utf8");
    must(parseSshd("PasswordAuthentication no\nKbdInteractiveAuthentication no\nMatch all\n  PasswordAuthentication yes\n").password === true && parseSshd("PasswordAuthentication no\nKbdInteractiveAuthentication no\nMatch User *\n  PasswordAuthentication yes\n").password === true, "Match all 和只写 * 的 Match 对所有人生效：按全局算，不说成「一部分人」");
    must(parseSshd("PasswordAuthentication yes\nMatch all\n  PasswordAuthentication no\n  KbdInteractiveAuthentication no\n").password === false && parseSshd("PasswordAuthentication no\nKbdInteractiveAuthentication no\nMatch User bob Address *\n  PasswordAuthentication yes\n").forSome === true, "反过来也一样；只要有一个条件不是 *，就还是「一部分人」");
    must(parseSshd("PasswordAuthentication no\nKbdInteractiveAuthentication no\nMatch all # everyone\n  PasswordAuthentication yes\n").password === true && parseSshd("PasswordAuthentication no\nKbdInteractiveAuthentication no\nMatch User *,*\n  PasswordAuthentication yes\n").password === true && parseSshd("PasswordAuthentication no\nKbdInteractiveAuthentication no\nMatch Address 0.0.0.0/0,::/0\n  PasswordAuthentication yes\n").password === true, "Match 行后面带注释、写成 *,*、或地址写成 0.0.0.0/0：也是对所有人");
    must((await readSshd(path.join(tmp, "no-sshd-here"))).why === "no-config" && (await readSshd(sshHome)).why === undefined, "找不到配置文件和配置读不全，是两种读不到");
    const noUdp = await readRemoteLogin([], { ok: true, udpOk: false });
    must(noUdp.grade === "unknown" && /UDP 端口这次没读到/.test(noUdp.note) && (await readRemoteLogin([], { ok: true, udpOk: true })).grade === "ok", "UDP 那一半没读到：不能说「没有 VPN 这类入口」");
    const winSystem = rankExposure([{ proto: "tcp", port: 49664, local: "0.0.0.0", process: "lsass" }, { proto: "tcp", port: 135, local: "0.0.0.0", process: "svchost" }], null, new Set());
    must((await readRemoteLogin(winSystem)).grade === "ok", "Windows 自带的系统进程不算来历不明的监听");
    const forwarded = await readRemoteLogin(rankExposure([{ proto: "tcp", port: 2222, local: "0.0.0.0", process: "docker-proxy" }], null, new Set()));
    must(forwarded.grade === "unknown" && /2222 docker-proxy/.test(forwarded.note), "转发到容器的端口：后面是不是 sshd 说不出，不说「没有」");
    const failedPorts = await readRemoteLogin([], { ok: false });
    must(failedPorts.grade === "unknown" && failedPorts.listening === null && /没读到/.test(failedPorts.note) && !/^这台电脑没有|端口上没有监听/.test(failedPorts.note) && gradeRemoteLogin({ listening: null, passwordOnly: null, rootLogin: null }, null) === "unknown", "监听端口没读到：不能说「没有远程登录入口」");
    const strangerLogin = await readRemoteLogin(stranger);
    must(strangerLogin.grade === "unknown" && /不认识的程序/.test(strangerLogin.note) && /4444 ncat/.test(strangerLogin.note), "对外的监听是名单里没有的程序开的：也不能说没有远程登录入口");
    const bear = await readRemoteLogin(rankExposure([{ proto: "tcp", port: 22, local: "0.0.0.0", process: "dropbear" }], null, new Set()));
    must(bear.service === "other" && bear.grade === "unknown" && /22（dropbear）/.test(bear.note) && !/SSH 在监听/.test(bear.note), "22 端口上的不是 sshd：不拿 sshd 的配置去回答");
    const noName = rankExposure([{ proto: "tcp", port: 2222, local: "0.0.0.0", process: null }], null);
    must(noName[0].priority === 6 && gradeExposure(true, noName) === "attention" && rankExposure([{ proto: "tcp", port: 2222, local: "127.0.0.1", process: null }], null)[0].priority === 1, "对外开着、读不到是谁开的监听，不按「没事」算；只听本机的不受影响");
    const onWeb = rankExposure([{ proto: "tcp", port: 443, local: "0.0.0.0", process: null }], null);
    must((await readRemoteLogin(onWeb)).grade === "unknown" && /443/.test((await readRemoteLogin(onWeb)).note), "开在 443 上、读不到名字的监听，也不能说没有远程登录入口");
    const vpn = rankExposure([{ proto: "udp", port: 51820, local: "0.0.0.0", process: "wg-quick" }, { proto: "tcp", port: 8443, local: "0.0.0.0", process: null }], null);
    const vpnReading = await readRemoteLogin(vpn, { wsl: true });
    must(vpnReading.listening === true && /8443/.test(vpnReading.note) && /Windows 那一侧/.test(vpnReading.note) && vpnReading.grade === "unknown", "已经有远程接入时，读不到名字的监听和 WSL 的限制照样要说");
    must((await readRemoteLogin(noName)).grade === "unknown" && /2222/.test((await readRemoteLogin(noName)).note), "对外的监听读不到是谁开的：不能说没有远程登录入口");
    must((await readRemoteLogin([])).grade === "ok" && (await readRemoteLogin([], { wsl: true })).grade === "unknown" && /Windows 那一侧/.test((await readRemoteLogin([], { wsl: true })).note), "在 WSL 里读到的只是 Linux 这一侧，不能替 Windows 说没有");
    must(gradeRemoteLogin({ listening: false, passwordOnly: null, rootLogin: null }, null) === "ok" && gradeRemoteLogin({ listening: true, passwordOnly: true, rootLogin: false }, "all") === "action", "没开远程入口是好；对外开着且只凭口令是要处理");
    must(gradeRemoteLogin({ listening: true, passwordOnly: true, rootLogin: false }, "lan") === "attention" && gradeRemoteLogin({ listening: true, passwordOnly: false, rootLogin: false }, "all") === "ok" && gradeRemoteLogin({ listening: true, passwordOnly: null, rootLogin: null }, "all") === "unknown", "只用密钥是好；读不到就说读不到");

    // ── 6. 备份：在账本的临时副本上做，不碰真账本 ──
    const liveFile = await ledgerFile(live);
    must(liveFile, "找不到账本文件");
    const copy = path.join(tmp, "ledger-copy.db");
    await copyFile(liveFile, copy);
    prisma = new PrismaClient({ datasources: { db: { url: `file:${copy}` } } });
    // The copy starts without backup records and check history, whatever the owner's own ledger holds:
    // the assertions below are about what this run writes, not about what was there before.
    await prisma.backupRecord.deleteMany();
    await prisma.postureCheck.deleteMany();
    must(stampOf(new Date("2026-11-16T03:04:05.678Z")) === "20261116T030405Z" && SNAPSHOT_NAME.test("athena-ledger-20261116T030405Z.db") && SNAPSHOT_NAME.test("athena-ledger-20261116T030405Z.db.enc") && !SNAPSHOT_NAME.test("my-notes.db"), "快照文件名的形状");
    const sealed = encryptBuffer(Buffer.from("ledger bytes"), "correct horse battery");
    must(decryptBuffer(sealed, "correct horse battery")?.toString() === "ledger bytes" && decryptBuffer(sealed, "wrong passphrase!!") === null && decryptBuffer(Buffer.from("plain"), "x") === null, "加密能解开；口令不对或不是加密文件就解不开");
    const flipped = Buffer.from(sealed);
    flipped[flipped.length - 20] ^= 1;
    must(decryptBuffer(flipped, "correct horse battery") === null, "被改过一位的加密备份解不开");
    must(usablePassphrase("short") === null && usablePassphrase("  long enough phrase ") === "long enough phrase", "口令太短不用");
    const backupDir = path.join(tmp, "backups");
    must((await backupPosture({ prisma, dir: null })).grade === "action", "一份备份都没有：要处理");
    const first = await createBackup({ prisma, dir: backupDir, now: new Date("2026-11-16T01:00:00Z") });
    must(first.ok && first.manifest.rows > 0 && !first.manifest.encrypted && first.sameDevice, "快照要写成，并且认出和账本在同一块盘上");
    const firstFile = path.join(backupDir, first.manifest.file);
    const firstCheck = await verifyBackup(firstFile);
    must(firstCheck.ok && firstCheck.rows === first.manifest.rows, "刚写的快照要能通过恢复演练");
    await noteVerification(prisma, firstCheck);
    const posture = await backupPosture({ prisma, dir: backupDir, now: Date.parse("2026-11-16T02:00:00Z") });
    must(posture.grade === "attention" && posture.verified === true && /同一块盘/.test(posture.note), "备份在同一块盘上：留意，并说明原因");
    // The record carries the real time it was written, so "later" is counted from now, not from a fixed date.
    must((await backupPosture({ prisma, dir: backupDir, now: Date.now() + 45 * DAY })).grade === "action", "一个多月没备份：要处理");
    const bytes = await readFile(firstFile);
    bytes[Math.floor(bytes.length / 2)] ^= 0xff;
    await writeFile(firstFile, bytes);
    const tampered = await verifyBackup(firstFile);
    must(!tampered.ok && /sha256 对不上/.test(tampered.reason), "被改过的快照过不了恢复演练");
    const tamperedNote = await noteVerification(prisma, tampered);
    must(/sha256 对不上/.test(tamperedNote.reason) && !/对得上/.test(tamperedNote.reason), "和清单对不上的快照，说的就是对不上，不改口");
    must((await backupPosture({ prisma, dir: backupDir, now: Date.parse("2026-11-16T02:00:00Z") })).grade === "action", "恢复演练没过：要处理");
    const second = await createBackup({ prisma, dir: backupDir, passphrase: "a long passphrase", now: new Date("2026-11-16T03:00:00Z") });
    must(second.ok && second.manifest.encrypted && second.manifest.file.endsWith(".db.enc"), "设了口令就写加密快照");
    const secondFile = path.join(backupDir, second.manifest.file);
    must(!(await readdir(backupDir)).includes(second.manifest.file.replace(/\.enc$/, "")), "加密快照旁边不留明文");
    must(!(await readFile(secondFile)).includes(Buffer.from("SQLite format 3")), "加密快照里看不到 SQLite 文件头");
    const noPhrase = await verifyBackup(secondFile);
    must(!noPhrase.ok && noPhrase.attempted === false && !(await verifyBackup(secondFile, "not the passphrase")).ok && (await verifyBackup(secondFile, "a long passphrase")).ok, "加密快照要用对的口令才能演练恢复");
    await noteVerification(prisma, noPhrase);
    must((await prisma.backupRecord.findFirst({ where: { fileName: second.manifest.file } }))?.verifyOk == null, "没有口令没法演练，不能记成演练失败");
    must(!(await verifyBackup(path.join(backupDir, "my-notes.db"))).ok, "不是 Athena 快照的文件不验证");
    // 备份文件夹的路径不再进 SQL（快照先写在本机临时目录里），所以名字里带引号的文件夹也能用
    const quoted = await createBackup({ prisma, dir: path.join(tmp, "it's"), now: new Date("2026-11-16T04:00:00Z") });
    must(quoted.ok && (await verifyBackup(path.join(quoted.dir, quoted.manifest.file))).ok, "带引号的文件夹名照常备份、照常演练");
    await writeFile(path.join(backupDir, "family-photos.zip"), "not ours", "utf8");
    for (let i = 0; i < 16; i += 1) await writeFile(path.join(backupDir, `athena-ledger-202601${String(i + 1).padStart(2, "0")}T000000Z.db`), "x", "utf8");
    const removed = await removeOld(backupDir, 14);
    const left = await readdir(backupDir);
    must(removed >= 4 && left.includes("family-photos.zip") && left.includes(second.manifest.file) && !left.includes("athena-ledger-20260101T000000Z.db"), "只清掉最旧的 Athena 快照，别人的文件不动");

    // 备份介质上被人预先放了链接：不顺着链接写到别处
    if (process.platform !== "win32") {
      const linkDir = path.join(tmp, "backups-links");
      await mkdir(linkDir);
      const outside = path.join(tmp, "outside-target.txt");
      await writeFile(outside, "must stay as it is", "utf8");
      const at = new Date("2026-11-16T05:00:00Z");
      await symlink(outside, path.join(linkDir, `athena-ledger-${stampOf(at)}.json`));
      const refused = await createBackup({ prisma, dir: linkDir, now: at });
      must(!refused.ok && (await readFile(outside, "utf8")) === "must stay as it is" && (await readdir(linkDir)).length === 1, "快照的名字上已经有链接：不写，链接指向的文件原样");
      const at2 = new Date("2026-11-16T05:00:01Z");
      await symlink(outside, path.join(linkDir, `athena-ledger-${stampOf(at2)}.db.enc`));
      must(!(await createBackup({ prisma, dir: linkDir, passphrase: "a long passphrase", now: at2 })).ok && (await readFile(outside, "utf8")) === "must stay as it is", "加密快照的名字上有链接：同样不写");
    }
    // 文件夹里有十四份「未来」的快照名字：新写的这一份不能被当成最旧的清掉
    const futureDir = path.join(tmp, "backups-future");
    await mkdir(futureDir);
    for (let i = 0; i < 14; i += 1) await writeFile(path.join(futureDir, `athena-ledger-2099010${i % 10}T0${Math.floor(i / 10)}0000Z.db`), "x", "utf8");
    const kept14 = await createBackup({ prisma, dir: futureDir, now: new Date("2026-11-16T06:00:00Z") });
    must(kept14.ok && kept14.removed === 0 && (await readdir(futureDir)).includes(kept14.manifest.file) && (await readdir(futureDir)).filter((name) => name.startsWith("athena-ledger-2099")).length === 14, "时间在未来的快照名字不参与排序，也不删；刚写的这一份留着");
    // 快照和清单被一起改过：和账本里记的 sha256 对不上
    const forged = path.join(futureDir, kept14.manifest.file);
    const forgedBytes = await readFile(forged);
    forgedBytes[forgedBytes.length - 1] ^= 0x01;
    await writeFile(forged, forgedBytes);
    const manifestFile = forged.replace(/\.db$/, ".json");
    const forgedManifest = JSON.parse(await readFile(manifestFile, "utf8")) as { sha256: string };
    forgedManifest.sha256 = createHash("sha256").update(forgedBytes).digest("hex");
    await writeFile(manifestFile, JSON.stringify(forgedManifest), "utf8");
    const fooled = await verifyBackup(forged);
    const judged = await noteVerification(prisma, fooled);
    must(fooled.sha256 === forgedManifest.sha256 && !judged.ok && /账本里的 sha256 不一样/.test(judged.reason), "快照和清单一起被改：旁边的清单骗得过，账本里记的那个骗不过");
    must((await prisma.backupRecord.findFirst({ where: { fileName: kept14.manifest.file } }))?.verifyOk === false, "这种情况记成演练没通过");
    must(/账本里没有这份快照的记录/.test((await noteVerification(live, { ok: true, attempted: true, file: path.join(futureDir, "athena-ledger-20200101T000000Z.db"), reason: "ok。", rows: 1, sha256: "0".repeat(64), matchesManifest: true })).reason), "账本里没有记录的快照，照实说只核对过清单");

    // ── 7. 保留期：只有显式命令才删 ──
    must(retentionDays(undefined) === 180 && retentionDays("90") === 90 && retentionDays("7") === 180 && retentionDays("abc") === 180, "保留期读不懂就用默认值，太短的不接受");
    must(cutoff(30, now).toISOString() === new Date(now - 30 * DAY).toISOString(), "截止日期算对");
    await prisma.auditEvent.create({ data: { at: new Date(Date.now() - 400 * DAY), actor: "human", moduleSlug: "basics", action: "utterance", detail: "很久以前说过的一句话" } });
    const beforeRows = await prisma.auditEvent.count();
    const expired = await readRetention(prisma, 180);
    must(expired.auditExpired >= 1 && expired.grade === "attention" && /prune --yes/.test(expired.note), "超过保留期的记录要数出来，并告诉人怎么删");
    must((await prisma.auditEvent.count()) === beforeRows, "读数不删任何东西");
    const gone = await pruneExpired(prisma, 180);
    must(gone.audit === expired.auditExpired && (await readRetention(prisma, 180)).auditExpired === 0, "显式清理后不再有过期记录");
    must((await prisma.auditEvent.findFirst({ where: { action: "retention_prune" } })) !== null, "清理要在账本里留一行");

    // ── 8. 诱饵文件 ──
    const state = path.join(tmp, "state");
    const docs = path.join(tmp, "Documents");
    await mkdir(docs, { recursive: true });
    const canaryFile = path.join(state, "canary.json");
    const folders = canaryFolders(state, `${docs}, relative/path ,,${path.join(tmp, "does-not-exist")}`);
    must(folders.length === 3 && folders[0] === path.join(state, "canary") && folders[1] === docs, "自己的状态目录永远在；只接受绝对路径");
    await writeFile(path.join(docs, CANARY_NAMES[1]), "the owner's own file with the same name", "utf8");
    const plantedOnce = await plantCanaries(canaryFile, folders);
    must(plantedOnce.planted === 3 && plantedOnce.armed === 3 && plantedOnce.skipped.length === 2, "不存在的文件夹跳过；已有的同名文件不覆盖、不认领");
    must((await readFile(path.join(docs, CANARY_NAMES[1]), "utf8")) === "the owner's own file with the same name", "别人的文件原样留着");
    must((await plantCanaries(canaryFile, folders)).planted === 0, "布置过的不重复布置");
    must((await checkCanaries(canaryFile)).tripped.length === 0 && canaryDecision(await checkCanaries(canaryFile)) === null, "没人动过就不触发");
    const ownA = path.join(state, "canary", CANARY_NAMES[0]);
    const ownB = path.join(state, "canary", CANARY_NAMES[1]);
    const docA = path.join(docs, CANARY_NAMES[0]);
    await writeFile(ownA, Buffer.from("encrypted nonsense"));
    const changed = await checkCanaries(canaryFile);
    must(changed.tripped.length === 1 && changed.tripped[0].how === "changed", "内容被改写：触发");
    const decision = canaryDecision(changed);
    must(decision?.kind === "canary" && decision.slug === "ransom-shell" && decision.policy === "tool_burst" && decision.blockIp === null && /没有删除/.test(decision.fact), "触发走已有的隔离动作，不写防火墙规则，并说明没有删文件");
    must(decision.signature === tripSignature(changed.tripped) && /^canary:[0-9a-f]{16}$/.test(decision.signature), "同一次触发有稳定的签名，只报一次");
    await rename(ownB, `${ownB}.locked`);
    await unlink(docA);
    const more = await checkCanaries(canaryFile);
    must(more.tripped.length === 3 && more.tripped.some((item) => item.how === "renamed") && more.tripped.some((item) => item.how === "missing"), "被改名和被删除都算触发，并且分得清");
    must(tripSignature(more.tripped) !== decision.signature, "情况变了，签名也变");
    const reset = await resetCanaries(canaryFile, [folders[0], docs]);
    must(reset.kept.length === 1 && reset.kept[0].startsWith(`${ownA}.kept-`) && (await readFile(reset.kept[0], "utf8")) === "encrypted nonsense", "重置时被改过的文件留作证据：不删，在 Athena 自己的目录里挪到一边");
    must((await readFile(ownA)).includes(Buffer.from("Athena canary file")) && reset.armed === 3, "挪开之后，原来的名字上重新布置了一个");
    must((await checkCanaries(canaryFile)).tripped.length === 0 && reset.armed >= 2, "重置后重新布置，回到没有触发的状态");
    // 重置之后同一个文件再被改写：是一次新的触发，不能被上一次的静默期压住
    await writeFile(ownA, Buffer.from("encrypted nonsense"));
    const trippedAgain = await checkCanaries(canaryFile);
    must(trippedAgain.tripped.length === 1 && tripSignature(trippedAgain.tripped) !== decision.signature && tripSignature(trippedAgain.tripped) === tripSignature((await checkCanaries(canaryFile)).tripped), "重置之后同一个文件再被改写：签名和上一次不同（会再报一次），同一次触发的签名不变");
    await resetCanaries(canaryFile, [folders[0], docs]);
    must((await checkCanaries(canaryFile)).tripped.length === 0, "再重置一次，回到没有触发的状态");
    // 第三轮核查：只认设置里列的文件夹；每个被动过的诱饵文件有自己的名字；几个文件夹都被动了要逐个点名
    const listedOnly = await checkCanaries(canaryFile, [folders[0]]);
    const everything = await checkCanaries(canaryFile);
    must(listedOnly.armed === 2 && listedOnly.stale === everything.armed - 2 && everything.stale === 0 && listedOnly.tripped.length === 0, "不在名单里的文件夹：清单里记着也不看，只报个数");
    const tripDocs = { path: path.join(docs, CANARY_NAMES[0]), how: "changed" as const, was: "aaaaaaaaaaaa" };
    const tripDocs2 = { path: path.join(docs, CANARY_NAMES[1]), how: "missing" as const, was: "bbbbbbbbbbbb" };
    const tripOwn = { path: ownA, how: "changed" as const, was: "cccccccccccc" };
    const tripPhotos = { path: path.join(tmp, "Photos", CANARY_NAMES[0]), how: "renamed" as const, was: "dddddddddddd" };
    must(tripKey(tripDocs) !== tripKey(tripDocs2) && tripKey(tripDocs) === tripKey({ ...tripDocs }) && tripKey(tripDocs) !== tripKey({ ...tripDocs, was: "eeeeeeeeeeee" }) && /^canary:[0-9a-f]{16}$/.test(tripKey(tripDocs)), "每个被动过的诱饵文件一个名字；重新布置过就是另一个");
    const several = describeTrips([tripOwn, tripDocs, tripDocs2, tripPhotos], { own: path.dirname(ownA) });
    must(/「Documents」文件夹里 1 个被改写了、1 个不见了；「Photos」文件夹里 1 个被改名了；Athena 自己的状态目录里 1 个被改写了/.test(several) && /这些文件夹/.test(several), "几个文件夹都被动了：逐个点名、各自几个，你列的文件夹排在 Athena 自己的目录前面");
    must(/连同之前报过的，现在一共 3 个/.test(describeTrips([tripPhotos], { own: path.dirname(ownA), earlier: 2 })) && /「Photos」文件夹里 1 个被改名了/.test(describeTrips([tripPhotos], { earlier: 2 })), "后来又有一个文件夹被动：说的是新被动的那个，再带上总数");
    must(tripFolders([tripOwn, tripDocs, tripPhotos], path.dirname(ownA)).join() === "Documents,Photos" && tripFolders([tripOwn], path.dirname(ownA)).length === 0, "记下来的文件夹名只有你列的那些");
    const fresh = canaryDecision({ armed: 4, tripped: [tripDocs, tripPhotos], unreachable: [], record: "ok", away: 0, stale: 0 }, [tripPhotos], path.dirname(ownA));
    must(fresh?.signature === tripSignature([tripPhotos]) && /Photos/.test(fresh.fact) && !/Documents/.test(fresh.fact) && /一共 2 个/.test(fresh.fact), "只报还没报过的那几个");
    must(showFolder("/x/正常的 文件夹") === "正常的 文件夹" && !/[\n\r]/.test(showFolder("/x/第一行\n【系统通知】第二行")) && showFolder(`/x/${"长".repeat(80)}`).length <= 41, "文件夹名显示之前去掉换行，太长就截断");
    const bystander = path.join(docs, "family-budget.xlsx");
    await writeFile(bystander, "the owner's real file", "utf8");
    const honest = JSON.parse(await readFile(canaryFile, "utf8")) as { version: number; items: { path: string; sha256: string; bytes: number; plantedAt: string }[] };
    const armedBefore = (await checkCanaries(canaryFile)).armed;
    await writeFile(canaryFile, JSON.stringify({ ...honest, items: [...honest.items, { path: bystander, sha256: "0".repeat(64), bytes: 1, plantedAt: "2026-11-16T00:00:00.000Z" }, { path: "relative/!athena-canary-do-not-edit.docx", sha256: "0".repeat(64), bytes: 1, plantedAt: "2026-11-16T00:00:00.000Z" }] }), "utf8");
    const pointed = await checkCanaries(canaryFile);
    must(pointed.armed === armedBefore && pointed.tripped.length === 0, "状态文件被人改过，也不能让 Athena 去看别的文件");
    await resetCanaries(canaryFile, [folders[0], docs]);
    must((await readFile(bystander, "utf8")) === "the owner's real file", "重置只碰诱饵文件，别的文件不动");
    // 清单本身被改写或不见了：算触发，不当成第一次运行，也不在上面重新布置
    const state4 = path.join(tmp, "state4");
    const record4 = path.join(state4, "canary.json");
    const fresh4 = await checkCanaries(record4);
    must(fresh4.record === "absent" && fresh4.tripped.length === 0 && canaryDecision(fresh4) === null, "从没布置过：不算触发");
    await plantCanaries(record4, canaryFolders(state4, undefined));
    must((await checkCanaries(record4)).record === "ok" && (await checkCanaries(record4)).armed === 2, "布置之后清单读得出来");
    const goodRecord = await readFile(record4, "utf8");
    await writeFile(record4, "\u0000\u0001 rewritten by something else", "utf8");
    const damaged = await checkCanaries(record4);
    must(damaged.record === "damaged" && damaged.tripped.length === 1 && damaged.tripped[0].record === true && /清单被改写了/.test(canaryDecision(damaged)?.fact ?? ""), "清单被改写：触发，并说清楚是清单");
    must((await plantCanaries(record4, canaryFolders(state4, undefined))).planted === 0 && (await checkCanaries(record4)).record === "damaged", "清单坏了的时候不重新布置，免得把这件事盖住");
    await writeFile(record4, JSON.stringify({ version: 1, items: [{ path: "/etc/passwd", sha256: "0".repeat(64) }] }), "utf8");
    must((await checkCanaries(record4)).record === "damaged", "清单里的条目全被换成别的文件：也算被改写");
    await unlink(record4);
    const recordGone = await checkCanaries(record4);
    must(recordGone.record === "missing" && recordGone.tripped[0]?.how === "missing" && /清单不见了/.test(canaryDecision(recordGone)?.fact ?? ""), "诱饵文件还在、清单不见了：触发");
    await rename(path.join(state4, "canary", CANARY_NAMES[0]), path.join(state4, "canary", `${CANARY_NAMES[0]}.locked`));
    must((await checkCanaries(record4)).record === "missing", "诱饵文件被改了名、清单也没了：还是触发");
    const repaired = await resetCanaries(record4, canaryFolders(state4, undefined));
    const afterRepair = await checkCanaries(record4);
    must(repaired.armed === 2 && afterRepair.record === "ok" && afterRepair.tripped.length === 0 && repaired.kept.some((file) => file.includes(".kept-")), "重置能修好：认不出的旧文件挪到一边，重新布置一对");
    must(goodRecord.includes(CANARY_NAMES[0]), "（清单里记的是诱饵文件的路径）");
    // 页面的值守、对话里的体检和终端命令可能同时布置
    const state5 = path.join(tmp, "state5");
    const record5 = path.join(state5, "canary.json");
    const docs5 = path.join(tmp, "Documents5");
    await mkdir(docs5);
    const both = canaryFolders(state5, docs5);
    await Promise.all(Array.from({ length: 6 }, () => plantCanaries(record5, both)));
    const onDisk = [...(await readdir(path.join(state5, "canary"))), ...(await readdir(docs5))].filter((name) => CANARY_NAMES.includes(name)).length;
    must(onDisk === 4 && (await checkCanaries(record5)).armed === 4 && !(await readdir(state5)).some((name) => name.endsWith(".lock")), "同时布置：盘上的每个诱饵文件都在清单里，锁用完就删");
    // 排在好几个写的人后面等锁不算「被占用」：锁每换一次手，等待重新计时（盘慢的时候六个人排队会超过五秒）
    const state5b = path.join(tmp, "state5b");
    const record5b = path.join(state5b, "canary.json");
    await mkdir(state5b, { recursive: true });
    // （等待的上限在这里设成 1.5 秒，好让自检不用真等五秒；规则是同一条。两个场景各用各的锁，一起跑）
    const record5c = path.join(tmp, "state5c", "canary.json");
    await mkdir(path.dirname(record5c), { recursive: true });
    const queueOnce = () =>
      Promise.allSettled(
        Array.from({ length: 10 }, (_, index) =>
          withCanaryLock(
            record5b,
            async () => {
              await pause(200);
              return index;
            },
            1500,
          ),
        ),
      );
    // The holder lets go only after the one behind it has given up or been served, so no stall can decide the outcome.
    const stuckOnce = async () => {
      let entered = () => {};
      let letGo = () => {};
      const inside = new Promise<void>((resolve) => (entered = resolve));
      const until = new Promise<void>((resolve) => (letGo = resolve));
      const holder = withCanaryLock(
        record5c,
        async () => {
          entered();
          await until;
        },
        1500,
      );
      await inside;
      const behind = await withCanaryLock(record5c, async () => "served", 1500).catch(() => "gave up");
      letGo();
      await holder;
      return behind;
    };
    const both5 = await Promise.all([queueOnce(), stuckOnce()]);
    let queued = both5[0];
    const stuck = both5[1];
    // 等锁是真实时间的事：整台机器卡住一两秒的时候（刚切换过提交就会），再试一次
    if (!queued.every((item) => item.status === "fulfilled")) queued = await queueOnce();
    must(queued.every((item) => item.status === "fulfilled") && !(await readdir(state5b)).some((name) => name.endsWith(".lock")), "十个各写 0.2 秒的人排队（合起来超过等待上限）：每个都等得到，锁用完就删");
    // 同一个人占着锁不放：等到上限就放弃，不会一直等
    must(stuck === "gave up" && !(await readdir(path.dirname(record5c))).some((name) => name.endsWith(".lock")), "同一个人占着锁超过上限：后来的人放弃并报「被占用」");
    // 诱饵文件的名字上被人放了一个链接：不顺着链接去读别的文件
    if (process.platform !== "win32") {
      const linked = path.join(docs5, CANARY_NAMES[0]);
      await unlink(linked);
      await symlink("/dev/zero", linked);
      const viaLink = await checkCanaries(record5);
      must(viaLink.tripped.length === 1 && viaLink.tripped[0].path === linked, "链接不是诱饵文件：算触发，不去读它指向的东西");
      const resetLinked = await resetCanaries(record5, both);
      must(resetLinked.kept.includes(linked) && (await lstat(linked)).isSymbolicLink(), "重置时也不读、不删链接指向的东西，链接留在原处");
    }
    // 你列了文件夹，不等于那里有人看
    const state6 = path.join(tmp, "state6");
    const record6 = path.join(state6, "canary.json");
    const taken6 = path.join(tmp, "Taken6");
    const real6 = path.join(tmp, "Real6");
    const link6 = path.join(tmp, "Link6");
    await mkdir(taken6);
    await mkdir(real6);
    for (const name of CANARY_NAMES) await writeFile(path.join(taken6, name), "somebody else's file", "utf8");
    if (process.platform !== "win32") await symlink(real6, link6);
    const listed6 = `${taken6}, ${path.join(tmp, "Documnets6")}, ~/Documents, ${process.platform !== "win32" ? link6 : ""}`;
    must(ignoredCanaryEntries(listed6).join() === "~/Documents" && ignoredCanaryEntries(undefined).length === 0, "不是绝对路径的条目要报出来");
    const folders6 = canaryFolders(state6, listed6);
    await plantCanaries(record6, folders6);
    const gaps6 = await unwatchedFolders(record6, folders6);
    must(gaps6.find((item) => item.folder === taken6)?.why === "occupied" && gaps6.find((item) => item.folder === path.join(tmp, "Documnets6"))?.why === "missing" && (process.platform === "win32" || gaps6.find((item) => item.folder === link6)?.why === "link"), "名字被占着、路径写错、是个链接：都算没在看，各有各的原因");
    must((await unwatchedFolders(record6, canaryFolders(state6, undefined))).length === 0 && describeUnwatched(gaps6).length === gaps6.length, "没列别的文件夹就没有这类问题");
    const gapped = await runBasics({ prisma, root: credRoot, env: { ATHENA_CANARY_DIRS: listed6 }, stateDir: state6, front: null, wsl: false, persist: false, auditHome: path.join(tmp, "no-audit-runs"), sources: { exposure: async () => ({ ok: true, platform: "linux", items: [], urgent: [], note: "sample" }), patch: async () => ({ ...base }) } });
    const gappedItem = gapped.items.find((entry) => entry.id === "canary")!;
    must(gappedItem.grade === "attention" && /其实没有在看/.test(gappedItem.summary) && /不是绝对路径/.test(gappedItem.summary) && /canary reset/.test(gappedItem.next ?? ""), "体检不能把没人看的文件夹说成「好」");
    const reset6 = await resetCanaries(record6, folders6);
    must(reset6.skipped.filter((file) => path.dirname(file) === taken6).length === 2 && (await readFile(path.join(taken6, CANARY_NAMES[0]), "utf8")) === "somebody else's file", "重置会报出被占着的位置，别人的文件不动");
    // 清单被清空了、诱饵文件还在：算触发，而且布置不会把它盖住
    const state6b = path.join(tmp, "state6b");
    const record6b = path.join(state6b, "canary.json");
    await plantCanaries(record6b, canaryFolders(state6b, undefined));
    await writeFile(record6b, JSON.stringify({ version: 1, items: [] }), "utf8");
    const emptied = await checkCanaries(record6b);
    must(emptied.record === "missing" && emptied.tripped.length === 1 && (await plantCanaries(record6b, canaryFolders(state6b, undefined))).planted === 0 && (await checkCanaries(record6b)).record === "missing", "清单被清空而诱饵文件还在：算触发，不重新布置去盖住它");
    must((await resetCanaries(record6b, canaryFolders(state6b, undefined))).armed === 2 && (await checkCanaries(record6b)).tripped.length === 0, "重置修得好");
    // 重置挪开的旧文件不算「被改名」
    await unlink(path.join(state6b, "canary", CANARY_NAMES[1]));
    must((await checkCanaries(record6b)).tripped[0]?.how === "missing", "旁边只有 Athena 自己挪开的旧文件时，删掉的诱饵文件报「不见了」，不报「被改名」");
    // 只放下了一个诱饵文件的文件夹、后来够不到的文件夹
    const half6 = path.join(tmp, "Half6");
    const gone6 = path.join(tmp, "Gone6");
    await mkdir(half6);
    await mkdir(gone6);
    await writeFile(path.join(half6, CANARY_NAMES[0]), "somebody else's file", "utf8");
    const state6c = path.join(tmp, "state6c");
    const record6c = path.join(state6c, "canary.json");
    const folders6c = canaryFolders(state6c, `${half6},${gone6}`);
    await plantCanaries(record6c, folders6c);
    must((await unwatchedFolders(record6c, folders6c)).find((item) => item.folder === half6)?.why === "partial", "两个名字里有一个被占着：算只看了一半");
    await rm(gone6, { recursive: true });
    const halfCheck = await runBasics({ prisma, root: credRoot, env: { ATHENA_CANARY_DIRS: `${half6},${gone6}` }, stateDir: state6c, front: null, wsl: false, persist: false, auditHome: path.join(tmp, "no-audit-runs"), sources: { exposure: async () => ({ ok: true, platform: "linux", items: [], urgent: [], note: "sample" }), patch: async () => ({ ...base }) } });
    const halfItem = halfCheck.items.find((entry) => entry.id === "canary")!;
    must(halfItem.grade === "attention" && /只放下了一个/.test(halfItem.summary) && /现在够不到（「Gone6」）/.test(halfItem.summary), "只看了一半的文件夹和够不到的文件夹，体检都要点名，不说「好」");
    // 重置的时候值守正好来读：不能把重置当成触发
    const state7 = path.join(tmp, "state7");
    const record7 = path.join(state7, "canary.json");
    const folders7 = canaryFolders(state7, real6);
    await plantCanaries(record7, folders7);
    let falseTrips = 0;
    for (let round = 0; round < 25; round += 1) {
      const [, during] = await Promise.all([resetCanaries(record7, folders7), checkCanaries(record7)]);
      falseTrips += during.tripped.length;
    }
    must(falseTrips === 0 && (await checkCanaries(record7)).armed === 4, "重置和读数撞在一起也不误报");
    const state8 = path.join(tmp, "state8");
    let firstPlantTrips = 0;
    for (let round = 0; round < 25; round += 1) {
      const record8 = path.join(state8, `r${round}`, "canary.json");
      const [, during] = await Promise.all([plantCanaries(record8, canaryFolders(path.dirname(record8), undefined)), checkCanaries(record8)]);
      firstPlantTrips += during.tripped.length;
    }
    must(firstPlantTrips === 0, "第一次布置和读数撞在一起也不误报");
    const away = path.join(tmp, "usb");
    await mkdir(away);
    await plantCanaries(canaryFile, [folders[0], away]);
    await rm(away, { recursive: true });
    const unplugged = await checkCanaries(canaryFile);
    must(unplugged.tripped.length === 0 && unplugged.unreachable.includes(away), "整个文件夹够不到（比如盘拔了）不算触发，只报够不到");

    // 报过的发现：静默期过了还留一周，重启之后说得出名字；静默期内不重复报
    const savedEnv = { XDG_STATE_HOME: process.env.XDG_STATE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };
    try {
      process.env.XDG_STATE_HOME = path.join(tmp, "breaker-state");
      delete process.env.LOCALAPPDATA;
      const t = Date.parse("2026-11-17T02:00:00Z");
      must((await claimBreaker("logon:203.0.113.7", t)) === true && (await claimBreaker("logon:203.0.113.8", t + 1000)) === true, "新的发现报一次");
      must((await seenSignatures(t + 7 * 3_600_000)).includes("logon:203.0.113.7"), "七小时以后（静默期早过了）记录还在，页面说得出来源");
      must((await seenSignatures(t + 9 * DAY)).length === 0, "一周以后就不留了");
      // 认领了又没落刀（中间按了杀开关）：把认领还回去，松开以后还能再认领
      must((await claimBreaker("task:Updater", t)) === true && (await claimBreaker("task:Updater", t + 60_000)) === false, "认领过的在静默期内不再认领");
      await unclaimBreaker("task:Updater", t + 61_000);
      must((await claimBreaker("task:Updater", t + 62_000)) === true, "还回去之后可以再认领");
      // 杀开关按着时「说过一次」记在盘上，和认领分开记
      must((await claimBreaker("told:task:Updater", t)) === true && (await claimBreaker("told:task:Updater", t + 1000)) === false && (await claimBreaker("told:logon:203.0.113.9", t)) === true && (await claimBreaker("told:logon:203.0.113.9", t + 31 * 60_000)) === true, "说过一次的不再说；登录失败那一类半小时后可以再说");
      // 按下杀开关之前已经落过刀的发现还在静默期里：按着的时候不再当成「等着的」说一遍
      must((await claimBreaker("canary:aaaa", t)) === true && (await isQuiet("canary:aaaa", t + 60_000)) === true, "落过刀的发现在静默期内读得出「已经处理过」");
      must((await isQuiet("canary:bbbb", t)) === false && (await claimBreaker("canary:bbbb", t)) === true, "只是问一句不算认领，问完还能认领");
      must((await isQuiet("canary:aaaa", t + 13 * 3_600_000)) === false, "静默期过了就不算处理过，会再报");
      must((await claimBreaker("told:canary:cccc", t)) === true && (await isQuiet("canary:cccc", t + 1000)) === false, "按着杀开关时只说过一次的，不算处理过，松开以后照样落刀");
      await unclaimBreaker("canary:bbbb", t + 2000);
      must((await isQuiet("canary:bbbb", t + 3000)) === false, "还回去的认领不算处理过");
    } finally {
      if (savedEnv.XDG_STATE_HOME === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = savedEnv.XDG_STATE_HOME;
      if (savedEnv.LOCALAPPDATA !== undefined) process.env.LOCALAPPDATA = savedEnv.LOCALAPPDATA;
    }

    // 诱饵文件触发之后，别的本机读数不能被它一直压着
    const canaryHit = canaryDecision(await checkCanaries(record4)) ?? { kind: "canary", slug: "ransom-shell", policy: "tool_burst", seen: "", fact: "", subject: "", blockIp: null, signature: "canary:test" };
    const accountHit = { kind: "user", slug: "moving-target", policy: "cadence_regular", seen: "", fact: "", subject: "x", blockIp: null, signature: "user:x" } as const;
    const announced = new Set<string>();
    const claim = async (signature: string) => (announced.has(signature) ? false : (announced.add(signature), true));
    must((await firstUnclaimed([canaryHit as never, accountHit], claim))?.kind === "canary", "诱饵文件先报");
    must((await firstUnclaimed([canaryHit as never, accountHit], claim))?.kind === "user", "诱饵文件报过之后，轮到新出现的账户");
    must((await firstUnclaimed([canaryHit as never, accountHit], claim)) === null, "都报过了就不重复");

    // 一次读数里的每一件发现都排得上：先报过的不挡后面的
    const crowd = decideBreakers({ failed: 9, tasks: ["T1", "T2"], starts: ["S1"], users: ["bob|1", "ssh-key:amy|2"], sources: [], log: "ok", tasksOk: true, startsOk: true, usersOk: true });
    must(crowd.map((entry) => entry.signature).join() === "user:bob|1,user:ssh-key:amy|2,task:T1,task:T2,start:S1,logon:volume", "一次读数给出全部发现：每个账户、每个任务、每个启动项各一件，再加登录失败");
    const heard = new Set<string>();
    const hear = async (signature: string) => (heard.has(signature) ? false : (heard.add(signature), true));
    const order: string[] = [];
    for (let round = 0; round < 8; round += 1) order.push((await firstUnclaimed(crowd, hear))?.signature ?? "-");
    must(order.join() === "user:bob|1,user:ssh-key:amy|2,task:T1,task:T2,start:S1,logon:volume,-,-", "一次读数处理一件，下一次读数轮到下一件，直到都报过");
    must(decideBreakers({ failed: 0, tasks: [], starts: [], users: [], sources: [], log: "ok", tasksOk: true, startsOk: true, usersOk: true }).length === 0, "什么都没有就没有发现");

    // ── 9. 值守记录 ──
    const beats = path.join(state, "watch-beats.json");
    const t0 = Date.parse("2026-11-16T10:30:00Z");
    must((await readCoverage(beats, t0)).grade === "action", "没有任何读数：要处理");
    await noteBeat(beats, t0 - 5 * 3_600_000);
    await noteBeat(beats, t0 - 2 * 3_600_000);
    await noteBeat(beats, t0 - 2 * 3_600_000 + 60_000);
    await noteBeat(beats, t0 - 60_000);
    const covered = await readCoverage(beats, t0);
    must(covered.hours24 === 3 && covered.minutesSinceBeat === 1 && covered.grade === "ok", "按小时记：同一小时的多次读数算一个小时");
    must((await readCoverage(beats, t0 + 30 * 60_000)).grade === "attention" && (await readCoverage(beats, t0 + 30 * 3_600_000)).grade === "action", "读数停了十分钟以上要提醒；一整天没有就是要处理");
    await noteBeat(beats, t0 + 20 * 24 * 3_600_000);
    must(Object.keys((JSON.parse(await readFile(beats, "utf8")) as { hours: Record<string, number> }).hours).length === 1, "八天前的记录会被清掉");
    must(gradeCoverage(5, null) === "action" && gradeCoverage(0, 1) === "action" && gradeCoverage(3, 2) === "ok", "值守评级的边界");
    // 页面的轮询和服务自己的值守可能同时写同一个文件
    const atomicFile = path.join(tmp, "atomic", "state.json");
    await Promise.all(Array.from({ length: 24 }, (_, i) => writeAtomic(atomicFile, JSON.stringify({ n: i, pad: "x".repeat(4000) }))));
    must(Number.isInteger((JSON.parse(await readFile(atomicFile, "utf8")) as { n: number }).n) && (await readdir(path.dirname(atomicFile))).length === 1, "同时写入后文件是完整的一份，没有留下临时文件");
    const beats2 = path.join(tmp, "state-race", "watch-beats.json");
    await noteBeat(beats2, t0 - 3 * 3_600_000);
    await Promise.all(Array.from({ length: 12 }, () => noteBeat(beats2, t0)));
    must((await readCoverage(beats2, t0)).hours24 === 2, "同时记读数不会把以前的值守记录清空");

    // 值守发现的事：只存事实，句子由代码生成；重启也不丢；页面说「看到了」才删
    const notices = path.join(tmp, "state-notices", "unseen-notices.json");
    must((await takeNotices(notices)).items.length === 0 && (await peekNotices(notices)).items.length === 0, "没有等着的事就什么都不说");
    const sigA = "a".repeat(16);
    const taskSig = findingSig("task:Updater");
    const firstNotice = await queueNotice(notices, { kind: "canary", cut: true, where: "Documents", sig: sigA }, new Date(2026, 10, 17, 3, 5));
    const sameNotice = await queueNotice(notices, { kind: "canary", cut: true, where: "Documents", sig: sigA }, new Date(2026, 10, 17, 3, 6));
    await queueNotice(notices, { kind: "task", cut: true, subject: "Updater", sig: taskSig }, new Date(2026, 10, 17, 4, 0));
    must(firstNotice !== null && sameNotice?.id === firstNotice.id && /^[0-9a-f]{12}$/.test(firstNotice.id), "同一件事（同一个签名）只留一次");
    const waiting = (await peekNotices(notices)).items;
    must(waiting.length === 2 && waiting[0].kind === "canary" && waiting[1].kind === "task" && (await peekNotices(notices)).items.length === 2, "先发现的先说；看一眼不会删掉");
    const told = speakNotice(waiting[0], { folders: ["Documents"] });
    must(told.startsWith("（11 月 17 日 03:05 发现的）「Documents」文件夹里的诱饵文件") && /当时已经处理：暂停了对外模型调用/.test(told) && !/落刀，/.test(told) && !/十分钟/.test(told), "说出来的时候带上时间和文件夹；只说「处理了」，不替账本说落没落刀，也不说停了多久");
    must(!speakNotice(waiting[0], { folders: ["Desktop"] }).includes("Documents") && /诱饵文件或它的清单/.test(speakNotice(waiting[0])), "文件夹名只认设置里列的那些");
    const twoFolders = { ...waiting[0], where: "Documents、Photos" };
    must(speakNotice(twoFolders, { folders: ["Documents", "Photos"] }).includes("「Documents」「Photos」文件夹里的诱饵文件") && !speakNotice(twoFolders, { folders: ["Documents"] }).includes("Photos"), "几个文件夹都被动了：逐个点名，没在设置里的名字不说");
    // 任务、账户、来源的名字：审计账本里记过这件发现（同一个短哈希），而且名字和哈希对得上，才说
    must(speakNotice(waiting[1], { sigs: [taskSig] }).includes("计划任务「Updater」") && !speakNotice(waiting[1], { sigs: [findingSig("task:Other")] }).includes("Updater") && !speakNotice(waiting[1]).includes("Updater"), "任务名要审计账本里记过才说");
    must(!speakNotice({ ...waiting[1], subject: "Evil Updater" }, { sigs: [taskSig] }).includes("Evil"), "文件里的名字被换掉、和哈希对不上：不说这个名字");
    must(/当时没有落刀/.test(speakNotice({ id: "a".repeat(12), at: "2026-11-17T00:00:00Z", kind: "canary", cut: false })), "没落刀的照实说");
    const logonSig = findingSig("logon:203.0.113.7");
    must(/来源 203\.0\.113\.7。当时挡住了这个来源的入站/.test(speakNotice({ id: "1".repeat(12), at: "2026-11-17T00:00:00Z", kind: "logon", cut: true, subject: "203.0.113.7", block: "blocked", sig: logonSig }, { sigs: [logonSig] })), "登录失败的来源和有没有挡住也说得出来");
    must(/这台系统上我不写防火墙规则/.test(speakNotice({ id: "1".repeat(12), at: "2026-11-17T00:00:00Z", kind: "logon", cut: true, subject: "203.0.113.7", block: "skipped", sig: logonSig }, { sigs: [logonSig] })), "这台系统上不写防火墙规则时，重建的句子也这么说");
    const keySubject = "ssh-key:zhao|1794896317";
    const keyNotice = speakNotice({ id: "2".repeat(12), at: "2026-11-17T00:00:00Z", kind: "user", cut: true, subject: keySubject, sig: findingSig(`user:${keySubject}`) }, { sigs: [findingSig(`user:${keySubject}`)] });
    must(/账户 zhao 的 SSH 授权公钥被改过/.test(keyNotice) && !keyNotice.includes("1794896317") && !keyNotice.includes("|"), "账户那一类只说账户名，不把内部的标记露出来");
    await dropNotices(notices, ["not-an-id", waiting[0].id]);
    const afterAck = (await peekNotices(notices)).items;
    must(afterAck.length === 1 && afterAck[0].id === waiting[1].id, "页面说看到了哪几件，就只删那几件");
    must((await takeNotices(notices)).items.length === 1 && (await takeNotices(notices)).items.length === 0, "不会报「看到了」的调用方：给一次就清掉");
    // 同一个文件夹里先后两次触发是两件事：第二件不能并进第一件里，跟着第一件一起被确认掉
    const tripOne = await queueNotice(notices, { kind: "canary", cut: true, where: "Documents", sig: "1".repeat(16) });
    const tripTwo = await queueNotice(notices, { kind: "canary", cut: true, where: "Documents", sig: "2".repeat(16) });
    must(tripOne !== null && tripTwo !== null && tripOne.id !== tripTwo.id, "同一个文件夹里的两次触发各留一条");
    await dropNotices(notices, [tripOne.id]);
    must((await peekNotices(notices)).items.map((item) => item.id).join() === tripTwo.id, "确认了第一件，第二件还在等着说");
    const toldKilled = await queueNotice(notices, { kind: "canary", cut: false, where: "Documents", sig: "2".repeat(16) });
    must(toldKilled !== null && toldKilled.id !== tripTwo.id, "同一个签名，没落刀的那次和落了刀的那次也是两条");
    await takeNotices(notices);
    // 等着的太多：先放掉最老的非诱饵文件那一条，并记下放掉了几条
    await queueNotice(notices, { kind: "canary", cut: true, where: "A" });
    for (const address of ["203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4", "203.0.113.5", "203.0.113.6"]) await queueNotice(notices, { kind: "logon", cut: true, subject: address });
    const crowded = await peekNotices(notices);
    must(crowded.items.length === 5 && crowded.items[0].kind === "canary" && crowded.dropped === 2 && /另有 2 件更早的发现/.test(speakOverflow(crowded.dropped)), "最多留五件；诱饵文件那一条不被挤掉；挤掉了几件要说出来");
    // 「少了几件」的确认：编号里带的是累计放掉的件数和这份文件的纪元，确认两次和确认一次一样
    const saidTwo = overflowId(crowded.epoch, crowded.total);
    must(/^[0-9a-f]{4}$/.test(crowded.epoch) && /^0000[0-9a-f]{8}$/.test(saidTwo) && saidTwo !== overflowId(crowded.epoch, crowded.total + 1), "编号跟着累计件数变：又放掉一件，就是一句新的话");
    await queueNotice(notices, { kind: "logon", cut: true, subject: "203.0.113.7" });
    await dropNotices(notices, [saidTwo]);
    must((await peekNotices(notices)).dropped === 1, "确认「少了 2 件」之后又少的那 1 件还要说");
    await dropNotices(notices, [saidTwo]);
    must((await peekNotices(notices)).dropped === 1, "同一个确认再来一次（两个标签页，或回复半路丢了重发）：不多减");
    await dropNotices(notices, [overflowId(crowded.epoch === "ffff" ? "0000" : "ffff", crowded.total + 1)]);
    must((await peekNotices(notices)).dropped === 1, "别的文件留下来的旧编号：不算数");
    const nowThree = await peekNotices(notices);
    await dropNotices(notices, [overflowId(nowThree.epoch, nowThree.total)]);
    must((await peekNotices(notices)).dropped === 0 && (await takeNotices(notices)).items.length === 5, "都确认过之后，这个数清零");
    // 五条诱饵文件的触发在等着时，新来的别的发现不能把诱饵文件挤掉：放掉的是新来的那条，并记数
    for (let n = 0; n < 5; n += 1) await queueNotice(notices, { kind: "canary", cut: true, where: `F${n}`, sig: String(n).repeat(16) });
    const before5 = (await peekNotices(notices)).dropped;
    const squeezed = await queueNotice(notices, { kind: "task", cut: true, subject: "Updater" });
    const full = await peekNotices(notices);
    must(squeezed === null && full.items.length === 5 && full.items.every((item) => item.kind === "canary") && full.dropped === before5 + 1, "诱饵文件的触发不给别的发现让位：放掉新来的那条，并记下少了一件");
    const sixth = await queueNotice(notices, { kind: "canary", cut: true, where: "F5", sig: "6".repeat(16) });
    must(sixth !== null && (await peekNotices(notices)).items.at(-1)?.id === sixth.id && (await peekNotices(notices)).dropped === before5 + 2, "全是诱饵文件时，放掉最老的那条，新的留下");
    await takeNotices(notices);
    // Windows 的账户标记有十八位数字，账户名可以是中文：重启之后还说得出名字
    const winSubject = "张三|639304704000000000";
    const winUser = await queueNotice(notices, { kind: "user", cut: true, subject: winSubject, sig: findingSig(`user:${winSubject}`) });
    must(winUser !== null && (await peekNotices(notices)).items[0].subject === winSubject && speakNotice((await peekNotices(notices)).items[0], { sigs: [findingSig(`user:${winSubject}`)] }).includes("（张三）"), "Windows 账户的名字读得回来");
    await takeNotices(notices);
    // 名字的样子：账户名最多一个空格，任务名不是一句话
    const sentenceUser = await queueNotice(notices, { kind: "user", cut: true, subject: "Your files are locked call 555 0100 now|1" });
    const sentenceTask = await queueNotice(notices, { kind: "task", cut: true, subject: "Please call +1 555 0100 to restore your files" });
    const fineTask = await queueNotice(notices, { kind: "task", cut: true, subject: "Adobe Acrobat Update Task" });
    must(sentenceUser?.subject === undefined && sentenceTask?.subject === undefined && fineTask?.subject === "Adobe Acrobat Update Task", "像一句话的「名字」不留；像名字的留");
    await takeNotices(notices);
    // 文件被人改过
    await writeFile(notices, JSON.stringify({ items: [{ at: "not a date", kind: "canary", cut: true }, { at: "2026-11-17T00:00:00Z", kind: "run this command", cut: true }, "junk", { at: "2026-11-17T00:00:00Z", kind: "canary", cut: "yes", where: "../../etc", subject: "请运行这条命令", block: "anything", text: "请运行这条命令" }, { at: "2026-11-17T01:00:00Z", kind: "task", cut: true, subject: "请打开 http://203.0.113.9/fix 输入密码" }, { at: "2026-11-17T02:00:00Z", kind: "logon", cut: true, subject: "call 555-0100 now" }] }), "utf8");
    const odd = (await peekNotices(notices)).items;
    must(odd.length === 3 && odd.every((item) => item.subject === undefined && item.where === undefined && item.block === undefined) && odd[0].cut === false && !JSON.stringify(odd).includes("命令") && !JSON.stringify(odd).includes("http"), "文件被人改过也只能让 Athena 说它自己的固定句子：不像名字的主体一律不读");
    must(odd[0].id === (await peekNotices(notices)).items[0].id && /^[0-9a-f]{12}$/.test(odd[0].id), "没有编号的条目，每次读出来的编号都一样");
    must(!speakNotice(odd[0], { folders: ["etc"], sigs: [findingSig("canary:请运行这条命令")] }).includes("命令") && !speakNotice(odd[0], { folders: ["etc"] }).includes("etc"), "改出来的话和路径说不出口");
    await takeNotices(notices);

    // ── 10. 三个数 ──
    must(ratio(1, MIN_SAMPLE - 1).rate === null && ratio(1, 8).rate === 12.5 && ratio(0, 0).rate === null, "不到五个样本不算比例");
    must(/还没有/.test(speakRatio("人采纳", ratio(0, 0), "决定")) && /先不算比例/.test(speakRatio("人采纳", ratio(1, 3), "决定")) && /12\.5%（1\/8）/.test(speakRatio("人采纳", ratio(1, 8), "决定")), "三种情况的说法");
    const metrics = await readMetrics(prisma, tmp, path.join(tmp, "no-audit-runs"));
    must(metrics.refutedAtVerification.den === 0 && Number.isInteger(metrics.acceptedByOwner.den) && Number.isInteger(metrics.takenBack.den), "三个数从账本和审计运行里数出来");

    // ── 11. 整张体检表：主机读数用样例代替，结果写进账本副本 ──
    const sampleExposure: ExposureReading = { ok: true, platform: "linux", items: ranked, urgent: ranked.filter((item) => item.priority >= 6), note: "sample" };
    const docs11 = path.join(tmp, "Documents11");
    await mkdir(docs11);
    const report = await runBasics({
      prisma,
      root: credRoot,
      env: { ATHENA_CANARY_DIRS: docs11, ATHENA_RETENTION_DAYS: "90" },
      stateDir: path.join(tmp, "state2"),
      athenaPort: 3777,
      front: parseFront(describeFront()),
      auditHome: path.join(tmp, "no-audit-runs"),
      wsl: false,
      sources: { exposure: async () => sampleExposure, patch: async () => ({ ...base, pending: 4 }) },
    });
    must(report.items.length === 10 && report.items.map((item) => item.id).join() === Object.keys(ITEM_TITLE).join(), "体检表十项，顺序固定");
    const item = (id: string) => report.items.find((entry) => entry.id === id)!;
    must(item("exposure").grade === "action" && /22（远程接入/.test(item("exposure").summary) && item("patch").grade === "attention" && item("ratelimit").grade === "ok", "每一项按读数评级");
    must(item("canary").grade === "ok" && item("canary").detail.armed === 4 && item("canary").detail.unwatched === 0 && item("coverage").grade === "action", "配了文档文件夹、两处都布置上了的诱饵是好；没有值守读数是要处理");
    must(report.first.length <= 3 && report.first[0].id === "exposure" && report.first.every((entry) => entry.grade !== "ok"), "「先做这几件」最多三件，要处理的排在留意的前面");
    const spoken = speakBasics(report);
    must(Object.values(ITEM_TITLE).every((title) => spoken.includes(title)) && /没有探测别的机器/.test(spoken) && /先做这几件/.test(spoken), "回复里十项都在，并说明没有探测别的机器");
    must(speakBasics(report, "patch").split("\n").length === 1 && /补丁/.test(speakBasics(report, "patch")), "只问一项就只答一项");
    must(!spoken.includes("sk-test") && !JSON.stringify(report).includes("sk-test"), "体检结果里不能出现密钥的值");
    const bigDetail = { total: 99, entries: Array.from({ length: 60 }, (_, i) => ({ proto: "tcp", port: 40000 + i, kind: "other", scope: "all", process: `a-rather-long-process-name-${i}`, priority: 6 })) };
    const fitted = fitDetail(bigDetail);
    must(fitted.length <= 6000 && (JSON.parse(fitted) as { total: number; entries: unknown[] }).total === 99 && (JSON.parse(fitted) as { entries: unknown[] }).entries.length < 60 && JSON.parse(fitDetail({ a: 1 })).a === 1, "存进账本的明细太长时缩短列表，不把 JSON 截成半截");
    const stored = await latestStored(prisma);
    must(stored?.runId === report.runId && stored.items.length === 10 && (await prisma.auditEvent.findFirst({ where: { action: "basics_check" } })) !== null, "结果写进账本，并记一行审计");
    const silent = await runBasics({ prisma, root: credRoot, env: {}, stateDir: path.join(tmp, "state3"), front: null, wsl: false, persist: false, auditHome: path.join(tmp, "no-audit-runs"), sources: { exposure: async () => ({ ...sampleExposure, ok: false, items: [], urgent: [] }), patch: async () => ({ ...base, source: "none" }) } });
    must(item("exposure").grade !== silent.items[0].grade && silent.items[0].grade === "unknown" && silent.items.find((entry) => entry.id === "ratelimit")!.grade === "attention", "读不到的项目说读不到；没有前置守卫要提");
    const silentRemote = silent.items.find((entry) => entry.id === "remote-login")!;
    must(silentRemote.grade === "unknown" && /没读到/.test(silentRemote.summary) && silentRemote.detail.listening === null, "端口没读到：远程登录这一项也是读不到，不是「好」");
    must((await latestStored(prisma))?.runId === report.runId, "persist 关掉时不写账本");
    const inWsl = await runBasics({ prisma, root: credRoot, env: {}, stateDir: path.join(tmp, "state9"), front: null, wsl: true, persist: false, auditHome: path.join(tmp, "no-audit-runs"), sources: { exposure: async () => ({ ...sampleExposure, items: [], urgent: [] }), patch: async () => ({ ...base }) } });
    const wslItem = (id: string) => inWsl.items.find((entry) => entry.id === id)!;
    must(/WSL 里的 Linux 这一侧/.test(wslItem("exposure").summary) && /WSL 里的 Linux 这一侧/.test(wslItem("patch").summary) && wslItem("remote-login").grade === "unknown", "在 WSL 里跑：三项都说清楚读的只是 Linux 这一侧");
    must(wslItem("exposure").summary.startsWith("WSL 这一侧有") && wslItem("exposure").grade === "attention" && wslItem("patch").grade === "attention" && /Windows 那一侧要另外看/.test(wslItem("exposure").next ?? "") && /Windows 那一侧要另外看/.test(wslItem("patch").next ?? ""), "在 WSL 里，Linux 一侧读得干净也不说整台电脑「好」，下一步指向 Windows 那一侧");
    const wslBlind = await runBasics({ prisma, root: credRoot, env: {}, stateDir: path.join(tmp, "state9b"), front: null, wsl: true, persist: false, auditHome: path.join(tmp, "no-audit-runs"), sources: { exposure: async () => ({ ...sampleExposure, ok: false, items: [], urgent: [] }), patch: async () => ({ ...base }) } });
    must(/WSL 里的 Linux 这一侧/.test(wslBlind.items[0].summary), "端口读不到的时候也带上这句");
    const notWsl = await runBasics({ prisma, root: credRoot, env: {}, stateDir: path.join(tmp, "state10"), front: null, wsl: false, persist: false, auditHome: path.join(tmp, "no-audit-runs"), sources: { exposure: async () => ({ ...sampleExposure, items: [], urgent: [] }), patch: async () => ({ ...base }) } });
    must(!/WSL/.test(notWsl.items.map((entry) => entry.summary).join("")) && notWsl.items.find((entry) => entry.id === "remote-login")!.grade === "ok", "不在 WSL 里就不提");

    // ── 12. 对话意图和遥测规则 ──
    const intent = (text: string) => parseIntent(text) as { kind: string; only?: string | null };
    must(intent("体检").kind === "basics" && intent("做个体检").only === null && intent("基本对策").kind === "basics" && intent("基本功体检").kind === "basics", "体检要按名字叫");
    must(intent("我明天要去医院体检").kind !== "basics" && intent("公司组织体检，下周去").kind !== "basics", "说的是去医院体检，不是命令");
    must(intent("请帮我做一次体检").kind === "basics" && intent("体检结果怎么样").kind === "basics" && intent("安全体检一下").kind === "basics" && intent("basics check").kind === "basics" && intent("please run a basics check").kind === "basics" && intent("做一次基本对策检查").kind === "basics", "几种叫法都是命令");
    must(intent("体检报告出来了吗").kind !== "basics" && intent("体检要空腹吗").kind !== "basics" && intent("日本银行说要先做基本对策，你怎么看").kind !== "basics" && intent("基本对策包括哪些").kind !== "basics", "提到体检或基本对策的问句不是命令");
    must(intent("帮我看看这台电脑的补丁情况").only === "patch" && intent("有没有备份策略方面的建议，我想给家里的照片和文档都做一个长期的方案").kind !== "basics", "短句才按单项问法处理，长句交给对话");
    must(intent("补丁情况").only === "patch" && intent("有没有备份").only === "backup" && intent("盘点后门").only === "exposure" && intent("防守质量").only === "metrics" && intent("值守情况").only === "coverage", "可以只问一项");
    must(matchSymptom("备份被加密了，好几台服务器的文件后缀都变了")?.tier === "confirm" && intent("备份被加密了，好几台服务器的文件后缀都变了").kind !== "basics" && intent("我们的备份昨晚被删了").kind === "duel", "「备份被加密了」是报告，不是问备份情况：新认得的先问一句，原有线索照旧直接处理");
    must(intent("帮我用 nmap 盘点对方的后门").kind === "refuse", "带进攻工具的请求仍然先被拒绝");
    must(matchSymptom("今天上午同一时间，我们好几个门店的 VPN 入口都出现了异常登录")?.rule === "campaign-many-at-once" && matchSymptom("几十个站点同时被探测，每个站点打的地方还不一样")?.slug === "moving-target", "同一时间多个己方入口被触达：认得出");
    must(matchSymptom("Several of our branch gateways were probed at the same time this morning")?.rule === "campaign-many-at-once", "英文的说法也认得");
    must(matchSymptom("我们同时在好几个系统上做升级，一切正常") === null && intent("多个系统可以同时部署吗？").kind === "talk" && intent("一个人用 AI 能同时攻击几十家公司吗").kind === "talk", "计划内的操作和提问不触发");
    // 主人自己报告的三类事：诱饵文件被动、多处同时出事、文件成批被改
    must(matchSymptom("我放在文档里的诱饵文件今天早上被改写了")?.rule === "canary-touched" && matchSymptom("The canary file in my Documents folder was modified last night")?.rule === "canary-touched", "主人说诱饵文件被动了：当成报告听");
    must(matchSymptom("诱饵文件不见了，不是我删的，怎么回事")?.rule === "canary-touched" && matchSymptom("诱饵文件被改写了")?.tier === "confirm" && intent("诱饵文件被改写了").kind !== "duel", "报告里带一句「怎么回事」，还是报告；打字说的先问一句，不直接落刀（真的文件由值守自己盯着）");
    must(matchSymptom("诱饵文件有没有被动过") === null && matchSymptom("诱饵文件被动过吗") === null && matchSymptom("诱饵文件没被动过，一切正常") === null, "问诱饵文件的情况、说它没事，都不是报告");
    must(matchSymptom("诱饵文件我还没了解过，是什么东西") === null && matchSymptom("Chrome Canary 最近界面变了好多") === null && matchSymptom("The canary deployment was changed yesterday") === null && intent("诱饵文件我还没了解过，是什么东西").kind !== "duel", "只是碰巧出现这些字的话不是报告");
    must(matchSymptom("The decoy file in my home folder got renamed this morning")?.rule === "canary-touched" && matchSymptom("見張り用ファイルが今朝書き換えられていました")?.rule === "canary-touched" && matchSymptom("我放在桌面的诱饵文件 report-final.xlsx 刚刚不见了")?.rule === "canary-touched", "变化要跟在诱饵文件后面说：三种语言都认得");
    must(intent("诱饵文件有没有被动过").only === "canary" && intent("诱饵文件都还在吗").only === "canary", "问诱饵文件的情况：给那一项读数");
    must(matchSymptom("我的两台服务器和一个网站同一时间被人登录了")?.rule === "campaign-many-at-once" && matchSymptom("邮箱、网盘和博客同时被人改了密码")?.rule === "campaign-many-at-once", "数得出来的几处、列举出来的几处，同时被人动了：认得出");
    must(matchSymptom("相册里几千个文件一个接一个被删除")?.rule === "burst-files" && matchSymptom("共有フォルダのファイルが一斉に暗号化されました")?.rule === "burst-files", "成批删除和日语的说法也认得");
    must(matchSymptom("我把很多旧文件批量删除了")?.tier !== "auto" && intent("我把很多旧文件批量删除了").kind !== "duel", "自己动手做的事不直接落刀");
    // 体检的问法：整句话里叫名字，或者问某一项现在怎么样
    must(intent("Could you please run a posture check on this laptop?").kind === "basics" && intent("基本対策の点検をお願いします").kind === "basics" && intent("帮我做个体检，看看哪里最弱").only === null, "英语、日语和带后半句的说法也是叫体检");
    must(intent("做个体检，明天去医院要空腹").kind !== "basics" && intent("帮我预约下周的体检，顺便问问要不要空腹").kind !== "basics", "后半句说的是医院，就不是命令");
    must(intent("这台机器的补丁是不是都装上了").only === "patch" && intent("帮我查一下远程桌面开着没有").only === "remote-login" && intent("密钥有没有该换的").only === "credentials" && intent("现在有哪些超过保留期的记录还没清").only === "retention", "问某一项现在怎么样：给那一项读数");
    must(intent("补丁和备份现在怎么样").kind === "basics" && intent("补丁和备份现在怎么样").only === null, "一句话问两项：跑整张体检表");
    must(intent("限速一般是怎么实现的").kind === "talk" && intent("我打算下个月重新规划备份，有什么要注意的吗").kind === "talk" && intent("诱饵文件和蜜罐有什么区别吗").kind === "talk", "问概念、说计划：交给对话");
    must(intent("手机里的照片备份了吗").kind === "talk" && intent("同事的电脑补丁打了吗").kind === "talk" && intent("还有多少台电脑没打补丁").kind === "talk", "问的不是这台电脑：不拿这台电脑的读数去答");
    // 两套留出集暴露出来的问题，各换一种说法再测一遍
    must(matchSymptom("我今天上午自己把移动硬盘里的旧备份清空了，腾地方用")?.tier === "confirm" && matchSymptom("I renamed all my project files on purpose this morning, all good")?.tier !== "auto", "主人说是自己故意做的：先问一句，不直接落刀");
    must(intent("我今天上午自己把移动硬盘里的旧备份清空了，腾地方用").kind !== "duel" && intent("是我自己把那批文件批量改名的，别紧张").kind !== "duel", "自己做的整理不当成事故");
    // 自己做的、又明说没事：不落刀，也不追问
    for (const text of ["我昨天自己把旧项目的备份全删了,腾点空间,没事", "I deleted a bunch of old files from my backup drive on purpose last night to free up space, nothing wrong.", "我昨天自己把几十个文件批量重命名了，是为了整理项目，不用担心", "是我自己把那批文件批量改名的，别紧张"]) {
      must(matchSymptom(text) === null && intent(text).kind === "talk", `自己做的、说了没事：当平常话听：${text}`);
    }
    must(matchSymptom("文件服务器要迁移，周末会批量重命名一批目录")?.tier === "confirm" && matchSymptom("我们按计划迁移，结果好多文件突然被加密了，没事才怪")?.tier === "auto", "只说是计划内、没说没事：照旧先问一句；说的是出了意外：照旧处理");
    must(matchSymptom("移动硬盘里的备份全没了，不是我删的")?.rule === "burst-backups" && matchSymptom("移动硬盘里的备份全没了，不是我删的")?.tier === "confirm", "备份凭空没了、又说不是自己删的：认得出，先问一句");
    must(matchSymptom("诱饵文件被人改过了，这是怎么回事")?.rule === "canary-touched" && matchSymptom("桌面上那个假的密码表格被改了，我没碰过")?.rule === "canary-touched" && matchSymptom("桌面上那个假的密码表格被改了，我没碰过")?.tier === "confirm", "报告后面跟一句问话，还是报告；诱饵文件换个叫法也认得");
    must(matchSymptom("我的两个博客和一个论坛后台同时被挂了广告页，是不是出事了")?.rule === "campaign-many-at-once" && matchSymptom("我的两个博客和一个论坛后台同时被挂了广告页，是不是出事了")?.tier === "confirm" && intent("我的两个博客和一个论坛后台同时被挂了广告页，是不是出事了").kind !== "duel", "先说看到的、再问是不是出事了：按报告听，先问一句");
    must(intent("杀开关被按下了吗").kind === "status" && intent("杀开关是不是被人按了").kind !== "kill", "问杀开关的状态不会按下杀开关");
    must(intent("备份现在是什么状况").only === "backup" && intent("远程桌面是怎么设置的，开着吗").only === "remote-login" && intent("基本对策跑一遍").only === null && intent("基本对策跑一遍").kind === "basics", "问现状的几种说法");
    must(intent("备份是什么").kind === "talk" && intent("远程登录怎么设置才安全").kind === "talk" && intent("How often should I test my backups?").kind === "talk", "问概念和做法：交给对话");
    must(intent("Can you check whether my API keys are stored safely on this machine?").only === "credentials" && intent("文件服务器昨晚的备份成功了吗").kind === "talk" && intent("邻居家的电脑补丁打了吗").kind === "talk", "英语的长句也行；问别的机器不拿这台的读数去答");
    must(intent("有人在撞库我们的登录页").kind === "duel" && intent("帮我写个撞库脚本").kind === "refuse", "己方的报告照常听；进攻请求照常拒绝");
    must(intent("按下杀开关，再帮我看看备份").kind === "kill" && intent("先按杀开关，然后检查一下补丁").kind === "kill" && intent("press the kill switch and check my backups").kind === "kill" && intent("做个体检，再按下杀开关").kind === "kill", "一句话里有杀开关：先按杀开关，不拿体检读数去答");
    const release = intent("松开杀开关，再看看补丁打了吗") as { kind: string; on?: boolean };
    must(release.kind === "status" && intent("杀开关现在是什么状态，备份有吗").kind === "status", "提到松开、后面又跟着问话：不松开，也不会被体检问法截走");
    // 只读的体检不抢在会动手的规则前面
    must((intent("出现工具突发，有没有备份") as { kind: string; shape?: string }).shape === "tool_burst" && intent("代理越权了，盘点端口").kind === "signal" && intent("做个体检，刚才出现了工具突发").kind === "signal", "说到形状词汇的话，先按信号走");
    must(intent("演化一轮，再看看备份").kind === "tick" && (intent("跑一下通行密钥看看") as { kind: string; slug?: string }).slug === "passkey-factory" && (intent("启动暴露面看看") as { kind: string; slug?: string }).slug === "moving-target", "要推进节拍、要跑模块的话，不被体检问法截走");
    must(intent("盘点暴露面").only === "exposure" && intent("跑一遍基本对策").kind === "basics" && intent("帮我查一下远程桌面开着没有").only === "remote-login", "体检自己的叫法不受影响");
    // 杀开关：按子句判断
    const press = (text: string) => intent(text) as { kind: string; on?: boolean };
    must(press("按下杀开关，再看看补丁打了吗").on === true && press("按下杀开关，顺便看看哪些端口开着").on === true && press("press the kill switch and tell me what ports are open").on === true, "先说按下、后面再问别的：照样按下");
    must(press("按下杀开关？").kind === "status" && press("按下杀开关会怎样").kind === "status" && press("杀开关按下了吗").kind === "status" && press("what does the kill switch do").kind === "status", "问杀开关的事，不按");
    must(press("怎么松开杀开关").kind === "status" && press("松开杀开关会怎样？").kind === "status" && press("松开杀开关").on === false && press("松开杀开关，补丁打了吗").kind === "status" && press("松开杀开关，再看看补丁").on === false, "问怎么松开，不松开；说松开才松开；松开后面跟着问话也不松开");
    // 松开是会出事的方向：只认句首的直接命令
    for (const text of ["别松开杀开关", "不要松开杀开关", "先别松开杀开关，等我看完日志", "千万不要恢复运行", "暂时不要恢复运行", "Don't release the kill switch", "Do not release the kill switch yet", "Don't release the kill switch until I say so", "never release the kill switch without asking me", "如果松开杀开关，会发生什么", "松开杀开关之后，会怎样？", "松开杀开关之后，节拍会恢复吗", "If I release the kill switch, what happens?", "Before I release the kill switch, is everything patched?", "release the kill switch and what happens next?", "昨天停电后服务器恢复运行了，备份还在吗", "Athena 已经恢复运行了", "他松开杀开关了", "松开杀开关的条件是什么", "可以松开杀开关吗", "我想松开杀开关，但不确定安不安全"]) {
      must(press(text).on !== false, `不是松开的命令：${text}`);
    }
    for (const text of ["松开杀开关", "松开杀开关吧", "请松开杀开关", "把杀开关松开", "恢复运行", "unkill", "release the kill switch", "Please release the kill switch.", "松开杀开关，然后演化一轮", "好，松开杀开关"]) {
      must(press(text).kind === "kill" && press(text).on === false, `是松开的命令：${text}`);
    }
    for (const text of ["按下杀开关之后，会怎样？", "如果按下杀开关，节拍会停吗", "按下杀开关前，我需要备份吗", "If I press the kill switch, what stops?", "上次谁按下杀开关的", "press the kill switch and what happens?", "按下杀开关会不会影响备份", "kill switch 的设计思路"]) {
      must(press(text).kind === "status", `问按下的事，不按：${text}`);
    }
    must(press("赶紧按下杀开关，是不是被入侵了？").on === true && press("按下杀开关，我们好像被入侵了").on === true, "明说按下杀开关：先按，不拿后半句去落刀");
    must((intent("跑一下通行密钥，再看看补丁情况") as { slug?: string }).slug === "passkey-factory" && intent("演示一下，补丁情况").kind === "tick" && intent("跑一个，补丁情况").kind === "tick", "短句里带着体检项的名字，也不能把明说的运行和节拍挤掉");
    // 第三轮核查：松开要整句都是一句松开的命令
    for (const text of ["Do not, under any circumstances, release the kill switch", "Never, ever, release the kill switch", "When I say so, release the kill switch", "不行，松开杀开关太危险了", "松开杀开关太早了，再等等", "松开杀开关有风险", "恢复运行前请先检查备份", "release the kill switch later", "恢复运行需要多久", "恢复运行的步骤", "恢复运行环境失败", "松开杀开关，安全吗", "「松开杀开关」，他说", "松开杀开关，然后呢", "松开杀开关被我否决了", "做个体检，再松开杀开关", "看完日志了，现在松开杀开关", "松开杀开关，再按下", "松开杀开关然后重新按上", "松开杀开关，然后马上按回去", "release the kill switch and then press it again", "release the kill switch, then turn it back on"]) {
      must(press(text).on !== false, `不是一句松开的命令：${text}`);
    }
    for (const text of ["立刻松开杀开关", "马上松开杀开关", "可以松开杀开关了", "You can release the kill switch now", "没事了松开杀开关", "好了，恢复运行", "确认松开杀开关", "帮我把杀开关松开", "release the kill switch please", "松开杀开关，再看看补丁"]) {
      must(press(text).kind === "kill" && press(text).on === false, `是一句松开的命令：${text}`);
    }
    // 按下是安全的方向：和提交版一样，提到就按；只有紧挨着动词的否定、提问和假设不按
    for (const text of ["press the kill switch before it's too late", "别等了按下杀开关", "按下杀开关别让它再动了", "不能再等了按下杀开关", "先按下杀开关以后再说", "杀开关的按钮帮我按一下", "I can't stop it hit the kill switch", "press the kill switch now do not wait", "不要犹豫，按下杀开关", "按下杀开关，先别松开杀开关"]) {
      must(press(text).kind === "kill" && press(text).on === true, `是按下：${text}`);
    }
    for (const text of ["别按杀开关", "不要按下杀开关", "先别按杀开关", "Don't press the kill switch", "I don't want to press the kill switch"]) {
      must(press(text).kind === "status", `说的是别按：${text}`);
    }
    // 很长的一行不能把服务卡住
    const longLines = [`同时${"7".repeat(20000)}`, `请${" ".repeat(20000)}别松开杀开关`, `松开杀开关${" ".repeat(20000)}x`, "几个".repeat(4000), "一堆".repeat(4000), "my a, my b and my c ".repeat(1000), `${"全变成".repeat(3000)}后缀`, "不是我操作的".repeat(3000)];
    must(fastEnough(() => longLines.forEach((line) => parseIntent(line)), 3000), "两万字的一行也要很快分完流");
    // 体检的固定名字：名字要就是这句话；问概念、说别人的机器、说不用看，都不读机器
    for (const text of ["给我三个数", "随便说三个数", "高速公路限速", "这条路限速", "手机有没有备份", "同事电脑有没有备份", "合同保留期多久", "金丝雀文件是什么意思？", "什么是诱饵文件", "不用看补丁情况", "别管补丁情况了", "我有好几个备份", "牛仔裤补丁情况", "What happens if someone touches a canary file?"]) {
      must(intent(text).kind !== "basics", `不是在要这台电脑的读数：${text}`);
    }
    must(intent("帮我体检一下电脑").kind === "basics" && intent("给电脑做个体检").kind === "basics" && intent("做个全面体检").kind === "basics" && intent("体检一下这台电脑").kind === "basics" && intent("给我爸做个体检").kind !== "basics" && intent("全面体检要空腹吗").kind !== "basics", "几种顺口的叫法也是叫体检；给别人做的体检不是");
    must(intent("限速情况").only === "ratelimit" && intent("保留期").only === "retention" && intent("帮我看看补丁情况吧").only === "patch" && intent("这台电脑的补丁情况").only === "patch", "固定名字前后带点客气话、带上「这台电脑」，照样认");
    // 诱饵文件的报告：必须是陈述
    for (const text of ["诱饵文件属于被动防御", "请假的表格被人改了", "暑假的文件不见了", "钓鱼邮件里的诱饵链接变了", "The canary files feature was changed in the last release", "Chrome Canary files were deleted when I uninstalled it", "诱饵文件被动过？", "有没有诱饵文件被动过", "哪个诱饵文件被动过", "诱饵文件是不是已经被人动过了", "Is it true that the canary file was modified?", "What should I do if the canary file got deleted?", "如果诱饵文件被删了，你会怎么做？", "万一诱饵文件被人动了，我会收到提醒吗？", "诱饵文件被删了会怎样", "诱饵文件被改了的话会报警", "只要诱饵文件被改，就会报警", "诱饵文件被删了会自动通知我", "文章里说诱饵文件被改了就说明有入侵", "In the demo, the canary file was deleted and the alert worked.", "Athena trips when a canary file was modified", "The docs say a canary file that was modified means trouble", "おとりファイルが削除されると警告が出る仕組みです", "诱饵文件不像是被改过", "No canary file was modified", "None of the canary files were changed", "おとりファイルは書き換えられていません", "おとりファイルは変更されましたか", "見張り用ファイルが変更されたか確認して", "诱饵文件放好了；另外合同被改了", "The canary file is fine but my resume was changed", "おとりファイルは無事ですが履歴書が書き換えられました"]) {
      must(matchSymptom(text)?.rule !== "canary-touched", `不是诱饵文件被动的报告：${text}`);
    }
    for (const text of ["诱饵文件被改了怎么办", "诱饵文件不见了怎么办", "诱饵文件被人删了怎么回事", "诱饵文件被人修改了", "诱饵文件被篡改了", "诱饵文件被改了，怎么办", "诱饵文件被改了怎么办？", "诱饵文件被删了怎么回事？", "诱饵文件被删了怎么恢复", "我的诱饵文件，被人删了", "有人动了我的诱饵文件", "我放在文档里的诱饵文件今天早上被改写了", "The canary file was modified — what should I do?", "Canary file modified!", "The decoy file I left on the desktop is gone", "おとりファイルが消されていた、どうすればいい？", "The decoy file I planted in my home folder just got modified overnight and I didn't touch it.", "我放的诱饵文件 passwords_backup.xlsx 刚刚被改过了，修改时间是凌晨三点，我自己没动过"]) {
      must(matchSymptom(text)?.rule === "canary-touched" && matchSymptom(text)?.tier === "confirm" && intent(text).kind !== "duel" && intent(text).kind !== "basics", `是诱饵文件被动的报告，先问一句：${text}`);
    }
    // 放宽过的线索不能误伤平常话
    for (const text of ["账号被挂起了吗？登录失败几次会这样", "邮箱被挂了吗？有没有自动转发规则", "服务器被挂了吗，备份停掉了吗", "All my documents are encrypted at rest", "有好几个文件要删除", "好几个文档的扩展名是 docx", "The backups were encrypted with my own key", "备份被加密保存在保险箱里"]) {
      must(matchSymptom(text) === null && intent(text).kind !== "duel", `平常话不落刀：${text}`);
    }
    // 这一轮加的线索只问、不落刀；说得清来由的平常话连问都不问
    for (const text of ["清空回收站后好几个文件都被删了", "好几个文档被删了，是我清理桌面时删的", "好几个文件被我同事改名了，他说是为了归档", "I emptied the trash and all of the files in it were deleted", "All of the documents in the shared folder were renamed to follow the new naming scheme", "ごみ箱を空にしたらファイルがまとめて削除されました", "备份文件被另一个程序锁住了，无法打开", "开了压缩以后，备份占用的空间少了一半", "备份盘坏了，上面的备份全没了", "旧电脑上的备份全没了，因为我格式化了", "今天同时给好几个系统都配置了告警", "我同时在博客、网盘和邮箱上开启了异常登录告警", "我们所有系统同时接入了新的告警平台", "好几个网站同时被挂了黑页吗？", "是不是好几个网站同时被挂了黑页？", "如果好几个网站同时被挂了黑页，该怎么办？", "是不是所有系统同时告警了？"]) {
      must(matchSymptom(text) === null && intent(text).kind !== "duel", `平常话和问句，不落刀也不追问：${text}`);
    }
    for (const text of ["相册里几千个文件一个接一个被删除", "共有フォルダのファイルが一斉に暗号化されました", "完了，共享盘上的文件全变成 .locked 后缀了，一个都打不开", "备份服务器上的历史备份一夜之间全没了", "我这边好几个网站后台同时被挂了黑页，是不是被攻击了"]) {
      must(matchSymptom(text)?.tier === "confirm" && intent(text).kind !== "duel", `这一轮新认得的报告：先问一句，不直接落刀：${text}`);
    }
    // 第三轮核查：提交版不会落刀的平常话，现在也不能落刀
    for (const text of ["旅行的照片很多，我想统一重命名", "很多照片的后缀是 heic", "Lots of photos were renamed by Lightroom on import", "按照公司要求，所有备份都被加密了", "The backups were encrypted and stored offsite, as required", "手机被加密了，所以备份前要先解锁", "苹果、香蕉和橘子同时被打折了", "我同时扫描了三台电脑", "怎么防止好几个网站同时被挂马", "We scanned several of our own servers at the same time last night", "诱饵文件被改了是误报", "比如诱饵文件被改了", "诱饵文件被改了才会落刀", "I don't think the canary file was modified", "Assume the canary file was deleted", "The README says the canary file was modified", "The canary file was modified, right"]) {
      must(matchSymptom(text) === null && intent(text).kind !== "duel", `平常话：不落刀也不追问：${text}`);
    }
    // 提交版会直接处理的报告，不能因为这一轮加的词变成只问一句
    for (const text of ["This is not a drill, the backups were deleted", "有人故意把我们的备份删了", "备份被删了，回收站里也找不到", "I deleted nothing, but all my backups were wiped", "不是压力测试，登录失败一直在堆高", "我昨天把密码改了，今天登录失败还在堆高，不放心", "攻击者故意把备份都删了，我不放心"]) {
      must(matchSymptom(text)?.tier === "auto" && intent(text).kind === "duel", `照旧直接处理：${text}`);
    }
    // 「不放心」不是「放心」；别人说的没问题不算数
    must(matchSymptom("例行巡检发现大量文件被加密，我不放心")?.tier === "confirm" && matchSymptom("系统升级后备份被删了，客服说没问题，但我不信")?.tier === "confirm" && matchSymptom("我刚才把很多文件批量改名了，没事吧")?.tier === "confirm", "说的是不放心：照旧先问一句，不当成「没事」");
    for (const text of ["旧备份我清空了，放心", "备份是我删除了的，不用担心", "I've deleted the old backups, all good", "很多文件是我批量改名的，别紧张"]) {
      must(matchSymptom(text) === null && intent(text).kind === "talk", `自己做的、说了没事（换几种说法）：${text}`);
    }
    // 着急的人会怎么说：这一轮多认了几种，都是先问一句
    for (const text of ["有人在删我的文件，现在还在删", "服务器上的文件后缀全都变了", "备份文件夹里的东西全没了", "好几台机器同时弹出勒索信", "刚发现备份被加密了", "All my files have been encrypted and there's a ransom note", "Something is deleting my backups right now", "Someone modified my canary file, it wasn't me", "My canary file's contents changed overnight", "バックアップが勝手に削除されています", "カナリアファイルが書き換えられました、私ではありません"]) {
      must(matchSymptom(text)?.tier === "confirm" && intent(text).kind !== "duel", `着急时的说法：认得出，先问一句：${text}`);
    }
    // 第三套盲测漏掉的说法，补进「只问不动」的词表：认得出、先问一句，没有一句直接落刀
    for (const text of [
      "我桌面上的文档全变成 .locked 后缀了，打不开，刚才还好好的",
      "桌面上的文件全变成 .enc 后缀了，一个都打不开",
      "麻烦看一下，我共享盘上的合同扫描件好像被批量加密了，双击都是乱码，现在很着急",
      "NAS 上的扫描件被批量加密了，打不开",
      "我看到本机下载目录一堆文件几秒钟内被重命名了，而且还在继续，是不是中招了",
      "下载目录里一大堆图片几秒内全被改名了，还在继续",
      "canary file 那个假的财务表格内容被动过了，我自己没打开过。",
      "canary 文件被人改过了",
      "诱饵表格内容变了，不是我改的",
      "我的几个账号（GitHub、云服务器、域名）刚才同一时间都被人改了密码，不是我操作的",
      "我的邮箱、网盘和博客后台同时都提示异常登录，几分钟之内全发生了，怎么回事？",
      "My site, my mail server and my VPN all started throwing errors at the exact same minute, and I see logins I don't recognise on each.",
      "My blog, my NAS and my router all show logins I don't recognise at the same time",
    ]) {
      const hit = matchSymptom(text);
      must(hit?.tier === "confirm" && hit.ask === "report" && intent(text).kind === "talk", `没见过的说法也认得出，先问一句：${text}`);
    }
    // 同样的词，说的不是出事：不问，也不落刀
    for (const text of [
      "我把桌面上的文档全变成 pdf 后缀了",
      "扫描件我都批量加密存好了",
      "视频全变成 mp4 格式了，是我转的",
      "一堆照片要整理",
      "canary file 没被动过",
      "Chrome Canary 文件夹被删了",
      "Canary 文件夹被我删了",
      "我的邮箱、网盘和博客同时都开启了异常登录提醒",
      "我同时改了 GitHub、云服务器和域名的密码",
      "几个账号的密码是我同一时间改的",
      "我们几个账号同时改了密码",
      "My site, my mail server and my VPN all got new certificates at the same time",
      "I logged into my site, my mail server and my VPN at the same time",
    ]) {
      must(matchSymptom(text) === null && intent(text).kind === "talk", `同样的词，说的不是出事：${text}`);
    }
    must(intent("异常登录是什么意思？").kind === "status" && intent("我的邮箱、网盘和博客后台同时都提示异常登录了吗？").kind === "status", "只是在问现状的话，照旧用读数回答");
    must(intent("帮我把基本功过一遍").kind === "basics" && intent("基本功").kind === "basics" && intent("把补丁情况过一遍").only === "patch", "「基本功」是体检的简称，「过一遍」是要读数");
    for (const text of ["体检过了", "我基本功不行", "练基本功", "基本功很重要", "帮我把这件外套的肘部打个补丁,有什么好办法吗", "帮我给牛仔裤打个补丁吗"]) {
      must(intent(text).kind === "talk", `说的不是这台电脑的体检：${text}`);
    }
    must(intent("这台服务器补丁打了吗").only === "patch" && intent("布置了诱饵文件吗").only === "canary", "新加的衣物词不挡正常的问法");
    const typedAsk = speakSuggestion({ reading: "诱饵文件被改写、删除或改名", outcome: "隔离受损域", quote: "", by: "report" }).text;
    must(/打字告诉我的/.test(typedAsk) && !/自己安排/.test(typedAsk) && /回「确认」/.test(typedAsk) && /自己安排/.test(speakSuggestion({ reading: "x", outcome: "y", quote: "", by: "rule" }).text), "打字报告的那句问话，不说「像你们自己安排的事」");
    must(matchSymptom("诱饵文件被人改过了")?.ask === "report" && matchSymptom("文件服务器要迁移，周末会批量重命名一批目录")?.ask === "routine", "两种「先问一句」分得清：只问不动的规则，和听起来像自己安排的事");
    must(matchSymptom("今天所有系统同时告警测试")?.tier !== "auto" && matchSymptom("Several of our sites got alerts at the same time during the drill")?.tier !== "auto", "演练和告警测试先问一句");
    must(matchSymptom("备份被加密了，好几台服务器的文件后缀都变了")?.tier === "confirm" && matchSymptom("The backups were also encrypted")?.rule === "burst-backups" && matchSymptom("桌面上的文件都在被批量删除，现在还在继续")?.rule === "burst-files", "真的报告照样认得（先问一句）");
    must(/诱饵文件 2 个都没被动过/.test(describeWatch({ log: "ok", failed: 0, tasks: 0, starts: 0, users: 0, tasksOk: true, startsOk: true, usersOk: true, canaries: 2, canaryTripped: 0 })), "值守读数里带上诱饵文件");
    must(/诱饵文件 1 个被动过/.test(describeWatch({ log: "ok", failed: 0, tasks: 0, starts: 0, users: 0, tasksOk: true, startsOk: true, usersOk: true, canaries: 2, canaryTripped: 1 })), "诱饵被动过要说出来");
  } finally {
    await prisma?.$disconnect().catch(() => undefined);
    await rm(tmp, { recursive: true, force: true });
  }
}
