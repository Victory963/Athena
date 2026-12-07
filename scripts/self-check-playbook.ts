/**
 * Self-check for the playbooks: the four stations, the session record, the door watch.
 *
 * No network, no model, and nothing depends on the machine it runs on: the reports are two short
 * texts written for this check, host readings are passed in, and the ledger is a temporary copy.
 */
import { execFileSync } from "child_process";
import { EventEmitter } from "events";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { artexActuatorFor } from "../src/lib/os/adversary-artex";
import { runBasics, type BasicsItem, type BasicsReport } from "../src/lib/os/basics";
import type { Exposure, ExposureReading } from "../src/lib/os/basics/exposure";
import { queueNotice, speakNotice, findingSig } from "../src/lib/os/basics/notices";
import { CLOSED_ACTUATORS, reviewCall } from "../src/lib/os/constitution";
import { memoryNote } from "../src/lib/os/memory-note";
import { parseIntent } from "../src/lib/os/dot-mind";
import { PLAYBOOKS, runPlaybook, speakGlance } from "../src/lib/os/playbook";
import { TECHNIQUES, techniqueById } from "../src/lib/os/playbook/attack";
import { BUILT_IN, authorDetections, manyAccountsAtOnce, parseAccessLog, parseAuthEvents, reportDetections, sprayThenSuccess, type AuthEvent, type History, type Telemetry } from "../src/lib/os/playbook/detect";
import { claimBreaker, isQuiet } from "../src/lib/os/local-breaker";
import { DOOR_BUCKET_MS, decideDoor, doorHoldsOutbound, doorSignOf, readDoorSigns } from "../src/lib/os/playbook/door";
import { investigate, parseFindingRow, reportInvestigation, type FindingRow } from "../src/lib/os/playbook/investigate";
import { prioritise, scoreOf, verdictOf, type Risk } from "../src/lib/os/playbook/posture";
import { assessExposure, risingNames, serverShellsIn, type HostFacts } from "../src/lib/os/playbook/recon";
import { REPORT_MAX_CHARS, extractThreatIntel, inert, refang, reportThreatIntel } from "../src/lib/os/playbook/threat-intel";

type DoorOptions = {
  file: string | null;
  now: () => number;
  delay?: (ms: number, run: () => void) => void;
  random?: () => number;
  wall?: () => number;
  timer?: { set: (ms: number, run: () => void) => unknown; clear: (handle: unknown) => void };
};
type DoorRecord = { token: string; days: Record<string, number>[]; signs: Record<string, { count: number; last: number; answered?: boolean }> };
type Door = {
  arrive: (request: Record<string, unknown>) => { action: string; kind?: string; delayMs?: number; body?: string; type?: string };
  leave: (status: number) => void;
  carried: (text: string) => void;
  tarpit: (decision: unknown, send: (page: { status: number; type: string; body: string }) => void) => void;
  snapshot: () => DoorRecord;
  save: () => void;
  token: () => string;
  waiting: () => number;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const doorWatch = require("./door-watch.cjs") as {
  DECOYS: Map<string, string>;
  decoyKind: (path: string) => string | null;
  agentFamily: (agent: string) => string;
  fakeBody: (kind: string, token: string) => { type: string; body: string };
  createDoorWatch: (options: DoorOptions) => Door;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const front = require("./serve.cjs") as {
  createHandler: (parts: { handle: (req: unknown, res: unknown) => void; limiter: { check: (method: string, pathname: string, caller: string) => { ok: boolean; limited?: string; retryAfterSec?: number } }; door: Door; front: string; answers: () => boolean; internalOf?: (req: unknown) => boolean }) => (req: unknown, res: unknown) => void;
};

function must(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`防护剧本自检：${message}`);
}

/** A report written for this check. Every name, address and hash in it is made up. */
const REPORT_EN = `Threat report: automated intrusion framework abused against small web hosts

Storm-1234 and a second cluster we track as Amber Sleet used the open-source pentest framework ARTEX with a large language model to work at machine speed.
The agents scanned internet-facing web applications (T1595.002), exploited an anonymous file upload flaw (T1190) and pulled down web shells with curl and netcat (T1505.003).
A password spray (T1110.003) against the mail portal ended with a successful sign-in. The agents then read /etc/shadow (T1003.008) and .env files (T1552.001), and one unknown step is tracked as T9999.
Retries of variants of the same request were seen, and two or three attack chains ran in parallel.

Indicators
| User Agent | Notes |
| artex-enrich/* | short GET, no redirects |
| norma/* | built-in web fetch |
Campaign addresses: 203.0.113.7, 198.51.100.20 (the staging host 10.0.0.5 is internal). The browser was Chrome/149.0.7827.55.
Download: hxxps://files.example[.]com/payload.sh and the domain cdn-update[.]net. Contact: abuse@example.org
Hash: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
CVE-2026-12345 is not required for any step.`;

const REPORT_ZH = `威胁通报：自动化渗透框架被用来攻击个人站点

攻击者用开源的渗透测试框架配合大模型，以机器速度对面向互联网的网站做端口扫描和目录枚举，
抓取 JavaScript bundle 和 source map，利用 SQL 注入和文件上传缺陷，上传 Web shell。
随后对多个账户做密码喷洒，登录成功后读取 /etc/shadow、.env 和私钥，导出数据库，并把数据外泄到文件共享服务。
被遏制后，对方换了一条路径重新尝试。`;

const listener = (port: number, kind: Exposure["kind"], scope: Exposure["scope"], name: string | null, priority = 6): Exposure => ({ proto: "tcp", port, local: scope === "loopback" ? "127.0.0.1" : "0.0.0.0", process: name, kind, scope, impact: 2, likelihood: 3, priority });

function exposureOf(items: Exposure[], ok = true): ExposureReading {
  return { ok, platform: "linux", items, urgent: items.filter((item) => item.priority >= 6), note: "" };
}

const item = (id: BasicsItem["id"], grade: BasicsItem["grade"], detail: Record<string, unknown> = {}, next: string | null = "按说明处理。"): BasicsItem => ({ id, title: `项目 ${id}`, issue: "", grade, summary: `${id} 的读数`, next, detail });

function basicsOf(items: BasicsItem[]): BasicsReport {
  return { runId: "self-check", at: new Date(0).toISOString(), items, first: [] };
}

const HOST: HostFacts = { webRoots: [], serverShells: [], shadow: { readableByMe: false, worldReadable: false }, privateKeys: { count: 2, loose: 0 }, cloudFiles: [".aws/credentials", ".npmrc"] };
const NO_LOGS: Record<Telemetry, boolean> = { "athena-door": false, "auth-log": false, "web-access-log": false, "process-events": false, "file-events": false, "network-flow": false, "cloud-audit": false };
const DAY = 86_400_000;

function fastEnough(work: () => unknown, limitMs: number): boolean {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 3 && best >= limitMs; round += 1) {
    const start = Date.now();
    work();
    best = Math.min(best, Date.now() - start);
  }
  return best < limitMs;
}

export async function checkPlaybook(live: PrismaClient) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "athena-playbook-check-"));
  let prisma: PrismaClient | null = null;
  try {
    // ── 1. 技术表 ──
    must(TECHNIQUES.length >= 60 && new Set(TECHNIQUES.map((entry) => entry.id)).size === TECHNIQUES.length, "技术表的编号不重复");
    must(TECHNIQUES.every((entry) => /^T\d{4}(\.\d{3})?$/.test(entry.id) && entry.name.length > 3 && entry.tactics.length > 0), "每项技术都有编号、名称和战术");
    must(techniqueById("t1110.003")?.name === "Brute Force: Password Spraying" && techniqueById("T1505.003")?.name === "Server Software Component: Web Shell" && techniqueById("T9999") === null, "名称来自 ATT&CK 的公开数据，不认识的编号不硬编");

    // ── 2. 第一站：读报告 ──
    const intel = extractThreatIntel(REPORT_EN);
    const ids = intel.techniques.map((entry) => entry.id);
    must(intel.title.startsWith("Threat report") && intel.actors.includes("Storm-1234") && intel.actors.includes("Amber Sleet"), "读出报告的题目和行为人");
    must(intel.tools.some((tool) => /artex/i.test(tool)) && intel.tools.some((tool) => /netcat/i.test(tool)), "读出报告点名的工具");
    for (const id of ["T1595.002", "T1190", "T1505.003", "T1110.003", "T1003.008", "T1552.001"]) must(intel.techniques.find((entry) => entry.id === id)?.how === "stated", `报告写明的编号按写明的记：${id}`);
    must(intel.unknownIds.includes("T9999") && !ids.includes("T9999"), "不在表里的编号只列出，不解读");
    const values = (kind: string) => intel.indicators.filter((entry) => entry.kind === kind).map((entry) => entry.value);
    must(values("ipv4").join() === "203.0.113.7,198.51.100.20", `地址：内网地址和版本号不是指标（读到 ${values("ipv4").join()}）`);
    must(values("user-agent").includes("artex-enrich/*") && values("user-agent").includes("norma/*") && !values("user-agent").some((value) => /Chrome/.test(value)), "用户代理只在报告说它是用户代理的地方取");
    must(values("url").join() === "https://files.example.com/payload.sh" && values("domain").join() === "cdn-update.net", "只有报告自己「去了武装」的网址和域名才算指标；网址里的主机名不再单算一次");
    must(values("sha256").length === 1 && values("cve").join() === "CVE-2026-12345" && values("email").join() === "abuse@example.org" && values("path").includes("/etc/shadow"), "哈希、漏洞编号、邮箱和文件路径");
    must(intel.behaviours.length >= 3 && intel.recommendations.length >= 3 && intel.recommendations[0].impact * intel.recommendations[0].feasibility >= intel.recommendations[intel.recommendations.length - 1].impact * intel.recommendations[intel.recommendations.length - 1].feasibility, "行为特征读得出；建议按影响和好不好做排");
    must(refang("hxxps://a[.]example(.)com and x[at]y[dot]org") === "https://a.example.com and x@y.org", "还原报告里去了武装的写法");
    const written = reportThreatIntel(intel);
    must(!/https?:\/\//i.test(written) && /hxxps:\/\/files\[\.\]example\[\.\]com/.test(written) && /威胁情报/.test(written), "写出来的报告里，网址是点不开的样子");

    // 读报告的边角：每一条都是一句话进，看读出了什么。
    const read = (text: string) => extractThreatIntel(`${text}\n`);
    const kinds = (text: string, kind: string) => read(text).indicators.filter((entry) => entry.kind === kind).map((entry) => entry.value).join();
    must(kinds("The password spray came from 203.0.113.7. A second source was 198.51.100.20.", "ipv4") === "203.0.113.7,198.51.100.20", "句子末尾的地址读得出，句号不碍事");
    must(kinds("The host ran kernel 5.15.0.91 and firmware 2.0.1.13; see section 1.2.3.4 of the appendix.", "ipv4") === "", "内核、固件的版本号和章节号不是地址");
    must(kinds("Callbacks went to 2001:db8::1 and 2001:db8:85a3::8a2e:370:7334 , seen at 12:34:56 from adapter 00:1a:2b:3c:4d:5e .", "ipv6") === "2001:db8::1,2001:db8:85a3::8a2e:370:7334", "缩写的 IPv6 读得出；钟点和网卡地址不是 IPv6");
    must(kinds('C2 (hxxps://files.example[.]com/payload.sh) and "hxxp://cdn-update[.]net/a" and URL:hxxp://fourth.example[.]com/c', "url") === "https://files.example.com/payload.sh,http://cdn-update.net/a,http://fourth.example.com/c", "括号、引号里和标签后面的去了武装的网址读得出");
    must(kinds("攻击者使用的域名包括evil-site[.]com、bad-cdn[.]net，下载地址是hxxps://files.example[.]com/payload.sh。", "domain") === "evil-site.com,bad-cdn.net" && kinds("地址 hxxp://files.example[.]com/a。之后外传。", "url") === "http://files.example.com/a", "中文句子里没有空格也读得出，网址到中文标点为止");
    must(kinds("Domains: evil-site[.]pw cdn-update[.]cloud panel[.]live", "domain") === "evil-site.pw,cdn-update.cloud,panel.live" && kinds("See https://plain.example/x,hxxp://bad[.]example/y", "url") === "http://bad.example/y", "去了武装的域名不挑后缀；粘在一起的普通链接仍然不算指标");
    must(kinds("The actor rotated the user agent between requests.\nThey then moved to SMB/445 and RDP/3389.\nPayloads were fetched over HTTP/1.1.", "user-agent") === "" && kinds("The hosting provider is registered in UA and RU.\nTraffic used HTTP/2 only.\nPorts: tcp/22 and udp/53.", "user-agent") === "", "提到用户代理的一句话后面，协议和端口不是用户代理；UA 也可以是国家代码");
    must(kinds("The web shells were written to uploads/*.php and the Accept header was image/* for every request.", "user-agent") === "" && kinds("The default user agents are artex-enrich/* and norma/* over HTTP/1.1.", "user-agent") === "artex-enrich/*,norma/*", "文件通配和内容类型不是用户代理；说了是用户代理的那一句里的才取");
    must(read("Heavy Rain delayed the response. A Ping Flood hit the gateway. Chinese Typhoon groups were blamed.").actors.length === 0 && read("Onyx Sleet and Salt Typhoon were named.").actors.join() === "Onyx Sleet,Salt Typhoon", "「大雨」「洪泛」不是行为人的名字");
    must(read("A sliver of the nuclei data was shared with the playwright who wrote the scene.").tools.length === 0 && read("The agents ran nmap, hydra and nuclei.").tools.join() === "nmap,hydra,nuclei" && read("hydra — A parallelized credential-testing tool").tools.join() === "hydra", "普通的词不当成工具；和别的工具排在一起、或者是一条释义的开头，才算");
    const techniquesOf = (text: string) => read(text).techniques.map((entry) => `${entry.id}:${entry.how}`).join();
    must(techniquesOf("The application stores orders in a SQLite file. Enrollment is handled by a central service at the end of the corridor.") === "" && techniquesOf("Source code: github.com/example-org/example-repo/blob/main/README.md") === "" && techniquesOf("Operators run commands by hand and the company offers web services to customers.") === "", "词里碰巧含着的字母（enrollment 里的 llm、corridor 里的 idor）不是技术");
    must(techniquesOf("Recommendations: put the admin panel behind a VPN, add the sources to an IP blocklist, disable SSH password login and use SSH keys.") === "" && techniquesOf("## Mitigations\nBlock RDP from the internet and rotate SSH keys.\n## Indicators\nThe actor then moved laterally over RDP.") === "T1021.001:described", "建议和缓解措施那一段讲的是防守，不读成对方的技术；出了那一段照常读");
    must(techniquesOf("See attack.mitre.org/techniques/T1110/003/ for the technique.") === "T1110.003:stated" && techniquesOf("t1110.002 was seen; we did not observe T1486.") === "" && read("t1110.002 was seen; we did not observe T1486.").unknownIds.join() === "T1110.002", "MITRE 网址里的写法认得出；报告说「没有观察到」的编号不算");
    const straddle = `${"x ".repeat(980)}9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 tail`;
    must(kinds(straddle, "sha256").length === 64 && kinds(straddle, "sha1") === "", "很长的一行在空格处切开：一个哈希不会被切成两半读错");
    must(read("勒索预警\n\n近期监测到某勒索团伙利用弱口令进行密码喷洒并加密文件。\n发布时间：2026年11月30日 来源：某安全中心").title === "勒索预警", "四个字的中文标题也是标题；发布时间那一行不是");
    // 报告里的字要先收拾干净，才能放进报告、标题和终端。
    const dirty = extractThreatIntel("\u001b]0;changed-title\u0007Threat \u001b[2K report ![s](HTTPS://203.0.113.9/t.png) [read more](ftp://203.0.113.9/more) www.evil-site.com\nA password spray \u001b[8m hidden \u001b[0m was seen from HTTP://203.0.113.7/payload and HTTPS://cdn.evil-site.com?id=1 .");
    const dirtyReport = reportThreatIntel(dirty);
    must(!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(dirtyReport) && !/[\u0000-\u001f]/.test(dirty.title) && dirty.techniques.every((entry) => !/[\u0000-\u001f]/.test(entry.evidence)), "控制字符（终端会照着做的那种）不进标题、依据和报告");
    must(!/https?:\/\/|ftp:\/\/|!\[|\]\(|www\./i.test(dirtyReport) && /hxxps:\/\//.test(dirtyReport) && /ftp\[:\]\/\//.test(dirtyReport), "大写的 HTTP、别的协议、图片和链接的写法、www 开头的地址：都写成点不开、不会被取的样子");
    must(inert("a\uD83Db") === "ab" && inert("x".repeat(199) + "\uD83D\uDE00").length === 199 && inert("| `code` <b>").trim() === "code b", "切在半个字上的不留半个字；表格和代码的记号去掉");

    const zh = extractThreatIntel(REPORT_ZH).techniques;
    for (const id of ["T1110.003", "T1505.003", "T1003.008", "T1552.001", "T1190", "T1595.001", "T1595.003", "T1594", "T1213.006", "T1552.004", "T1588.002"]) {
      must(zh.find((entry) => entry.id === id)?.how === "described", `没有写编号的中文报告，从描述里读出 ${id}`);
    }
    must(extractThreatIntel("x".repeat(REPORT_MAX_CHARS + 10)).truncated && !extractThreatIntel("short").truncated, "超长的报告只读前面，并且说出来");
    const long = [`${"203.0.113.7 ".repeat(20000)}`, `${"a.".repeat(60000)}com`, `${"T1190 ".repeat(30000)}`, `${"hxxp://".repeat(30000)}`, `${"artex-enrich/".repeat(20000)}*`, `${"密码喷洒".repeat(40000)}`];
    must(fastEnough(() => long.forEach((text) => extractThreatIntel(text)), 4000), "很长的一段文字也要很快读完");
    const hostile = extractThreatIntel('Storm-1234 used T1190. <script>alert(1)</script> | `rm -rf` | hxxp://evil[.]com/a?b=<img src=x>');
    must(!/<script|<img|`rm/.test(reportThreatIntel(hostile)), "报告里的尖括号和反引号不原样写出去");

    // 报告是别人写的文字，可以专门写来拖慢读它的程序：一长串数字、十万个一两个字的行，都要很快读完。
    for (const [name, hostile] of [["一长串数字", "1".repeat(REPORT_MAX_CHARS)], ["十万行短行", Array.from({ length: 100_000 }, (_, index) => `ab${index % 10}`).join("\n")], ["一长串点和数字", "1.2.3.4.".repeat(50_000)], ["没有空格的一长串字母", `hxxp ${"enumeratrotat".repeat(30_000)}`]] as const) {
      const hostileStart = Date.now();
      const read = extractThreatIntel(hostile);
      reportThreatIntel(read);
      must(Date.now() - hostileStart < 4000, `专门写来拖慢的文字也在几秒内读完：${name}`);
    }

    // ── 3. 第二站：侦察 ──
    const open = [listener(8080, "dev-server", "all", "node", 9), listener(5432, "data-store", "all", "postgres", 9), listener(22, "remote-access", "lan", "sshd", 6), listener(631, "other", "all", null, 6), listener(3000, "web", "loopback", "node", 2)];
    const basics = basicsOf([item("exposure", "action"), item("remote-login", "action", { passwordOnly: true }), item("credentials", "ok", { secrets: ["API_KEY"] }), item("patch", "attention"), item("backup", "action"), item("canary", "ok"), item("coverage", "ok")]);
    const recon = assessExposure({ intel, exposure: exposureOf(open), host: HOST, basics });
    const state = (surface: string) => recon.surfaces.find((entry) => entry.surface === surface)?.state;
    must(recon.listeners === 5 && recon.beyond === 4 && recon.confirmed === false, "数监听端口；「能不能打进来」永远不说确认");
    must(state("web-listener") === "present" && state("password-login") === "present" && state("secrets-in-files") === "present" && state("shadow") === "absent" && state("web-root") === "absent", "报告里的技术要用到的东西，逐类说这里有没有");
    must(recon.paths.length === 4 && recon.paths[0].impact === "high" && recon.paths.some((entry) => entry.impact === "medium" && /读不到/.test(entry.reach.join())) && recon.paths.filter((entry) => entry.impact === "high").length === 2, "假设被接管：自己账户开的、对所有接口的入口够得到凭据文件，是高；读不到是谁开的，是中");
    must(recon.candidates.some((entry) => entry.surface === "password-login") && recon.limits.some((line) => /渗透测试/.test(line)) && recon.limits.some((line) => /没有连接任何端口/.test(line)), "口令登录排进候选；边界每次都说");
    const unread = assessExposure({ intel, exposure: exposureOf([], false), host: { webRoots: null, serverShells: null, shadow: null, privateKeys: null, cloudFiles: null }, basics: null });
    must(unread.surfaces.filter((entry) => entry.state === "unread").length >= 5 && !unread.surfaces.some((entry) => entry.state === "absent" && /监听/.test(entry.evidence)), "读不到的说读不到，不当成没有");
    const shells = assessExposure({ intel, exposure: exposureOf(open), host: { ...HOST, serverShells: [{ parent: "nginx", shell: "sh" }], webRoots: [{ dir: "/var/www", scripts: 4, recent: ["s1.php", "s2.php", "s3.php"], rising: true }] }, basics });
    must(shells.candidates.filter((entry) => entry.surface === "web-root" && entry.severity === 3).length === 2, "网页服务器拉起命令行、名字递增的新脚本：都排进候选");
    must(risingNames(["s1.php", "s2.php", "s3.php"]) && !risingNames(["index.php", "about.php", "s1.php"]) && !risingNames(["a1.php", "b2.php", "c3.php"]), "名字递增的一组文件认得出");
    // 没读到和没有，是两回事。
    const halfRead = assessExposure({ intel, exposure: exposureOf(open), host: { ...HOST, serverShells: null, webRoots: [] }, basics });
    must(halfRead.surfaces.find((entry) => entry.surface === "web-root")?.state === "unread" && /进程表这次没读到/.test(halfRead.surfaces.find((entry) => entry.surface === "web-root")?.evidence ?? ""), "进程表没读到：不说「没有网页服务器拉起的命令行」");
    const locked = assessExposure({ intel, exposure: exposureOf(open), host: { ...HOST, webRoots: [{ dir: "/var/www", scripts: 0, recent: [], rising: false, unreadable: true }] }, basics });
    must(locked.surfaces.find((entry) => entry.surface === "web-root")?.state === "unread" && /列不出/.test(locked.surfaces.find((entry) => entry.surface === "web-root")?.evidence ?? ""), "网站目录在、却列不出文件：是读不到，不是没有脚本");
    const noCheck = assessExposure({ intel, exposure: exposureOf(open), host: { ...HOST, cloudFiles: [], privateKeys: null }, basics: null });
    must(noCheck.surfaces.find((entry) => entry.surface === "secrets-in-files")?.state === "unread" && noCheck.paths.every((entry) => entry.impact !== "low") && noCheck.paths.some((entry) => /没读全/.test(entry.why)) && /这次没读到/.test(noCheck.surfaces.find((entry) => entry.surface === "ssh-keys" || entry.surface === "accounts" || entry.surface === "scheduled")?.evidence ?? "值守在不在跑，这次没读到"), "体检没读到：密钥文件是读不到；凭据没读全的路径不评成低；值守在不在跑照实说");
    const watched = assessExposure({ intel: { ...intel, techniques: [{ id: "T1053.003", name: "Cron", tactics: ["persistence"], surface: "scheduled", how: "stated", evidence: "" }] }, exposure: exposureOf(open), host: HOST, basics: basicsOf([item("coverage", "action")]) });
    must(/值守现在的情况/.test(watched.surfaces[0].evidence) && !/每分钟看一次/.test(watched.surfaces[0].evidence), "值守没在跑的时候，不说「值守每分钟看一次」");
    // Windows 上谁的程序都读得到名字，所以不能说「它以你的账户运行」。
    const onWindows = assessExposure({ intel, exposure: { ...exposureOf(open), platform: "win32" }, host: HOST, basics });
    must(recon.paths.some((entry) => /它以你的账户运行/.test(entry.why)) && onWindows.paths.every((entry) => !/它以你的账户运行/.test(entry.why)) && onWindows.paths.some((entry) => /读不出它以哪个账户运行/.test(entry.why)), "Linux 上读得到程序名才说是你的账户；Windows 上照实说读不出账户");
    must(serverShellsIn("  10 1 nginx\n  11 10 sh\n  20 1 bash\n  21 20 sh\n  30 1 php-fpm8.2\n  31 30 bash\n").length === 2, "从进程表里找出网页服务器拉起的命令行");

    // ── 4. 第三站：检测 ──
    const now = Date.parse("2026-12-01T03:00:00Z");
    const quiet: History = { now, ledgerDaily: Array.from({ length: 14 }, () => 0), door: null, auth: [], authDays: 14, web: [], webDays: 14, processEvents: false };
    const logs = { ...NO_LOGS, "auth-log": true, "web-access-log": true };
    const calm = authorDetections({ intel, history: quiet, available: logs });
    const rating = (found: typeof calm, id: string) => found.proposals.find((entry) => entry.id === id)?.rating;
    must(calm.proposals.length >= 6 && rating(calm, "password-spray-then-success") === "ready" && /不吵/.test(calm.proposals.find((entry) => entry.id === "password-spray-then-success")?.why ?? ""), "回放了十四天、一次没响：估计可以启用，并说明这只代表不吵");
    must(rating(calm, "web-server-starts-a-shell") === "gap" && rating(calm, "script-written-into-a-web-root") === "gap", "没有那种日志：标成缺日志，不装作回放过");
    must(authorDetections({ intel, history: { ...quiet, authDays: 2 }, available: logs }).proposals.find((entry) => entry.id === "password-spray-then-success")?.rating === "review", "不够三天的日志：不评");
    const spray: AuthEvent[] = [];
    for (let attack = 0; attack < 6; attack += 1) {
      const at = now - (attack + 1) * DAY;
      for (let user = 0; user < 6; user += 1) spray.push({ at: at + user * 1000, ok: false, user: `user${user}`, source: `203.0.113.${attack}` });
      spray.push({ at: at + 60_000, ok: true, user: "user3", source: `203.0.113.${attack}` });
    }
    must(sprayThenSuccess(spray, now).alerts.length === 6 && sprayThenSuccess(spray.filter((event) => !event.ok), now).alerts.length === 0, "喷洒之后同一来源登录成功才算；只有失败不算");
    must(manyAccountsAtOnce(Array.from({ length: 12 }, (_, index) => ({ at: now - 5000 + index * 100, ok: false, user: `u${index}`, source: "198.51.100.9" })), now).alerts.length === 1, "一分钟里十个以上不同账户失败");
    // 窗口的边：五个账户散在十一分钟里不算；喷洒过去三十一分钟才登录成功也不算。
    const slow: AuthEvent[] = Array.from({ length: 5 }, (_, index) => ({ at: now - DAY + index * 165_000, ok: false, user: `slow${index}`, source: "203.0.113.50" }));
    must(sprayThenSuccess([...slow, { at: now - DAY + 12 * 60_000, ok: true, user: "slow1", source: "203.0.113.50" }], now).alerts.length === 0, "五个账户散在十一分钟里：不算一次喷洒");
    const quick: AuthEvent[] = Array.from({ length: 5 }, (_, index) => ({ at: now - DAY + index * 1000, ok: false, user: `quick${index}`, source: "203.0.113.51" }));
    must(sprayThenSuccess([...quick, { at: now - DAY + 4000 + 31 * 60_000, ok: true, user: "quick1", source: "203.0.113.51" }], now).alerts.length === 0 && sprayThenSuccess([...quick, { at: now - DAY + 4000 + 29 * 60_000, ok: true, user: "quick1", source: "203.0.113.51" }], now).alerts.length === 1, "喷洒之后半小时内登录成功才算");
    must(sprayThenSuccess([...quick, { at: now - DAY + 60_000, ok: true, user: "quick1", source: "203.0.113.52" }], now).alerts.length === 0, "别的来源登录成功不算");
    // 真的喷洒一分钟能写几千行：回放不能在它该看的那种日志上慢下来。
    const flood: AuthEvent[] = [];
    for (let index = 0; index < 120_000; index += 1) flood.push({ at: now - DAY + index * 15, ok: false, user: `acct${index % 900}`, source: "203.0.113.60" });
    flood.push({ at: now - DAY + 120_000 * 15 + 1000, ok: true, user: "acct7", source: "203.0.113.60" });
    const floodStart = Date.now();
    const flooded = sprayThenSuccess(flood, now);
    const floodMinutes = manyAccountsAtOnce(flood, now);
    must(flooded.alerts.length === 1 && flooded.entities === 1 && floodMinutes.alerts.length === 30 && floodMinutes.entities === 1 && Date.now() - floodStart < 5000, "十二万行的喷洒日志：回放在几秒内做完，结果不变");
    const noisy = authorDetections({ intel, history: { ...quiet, auth: spray }, available: logs });
    must(rating(noisy, "password-spray-then-success") === "tuning" && noisy.threshold === 3 && /先调/.test(noisy.proposals.find((entry) => entry.id === "password-spray-then-success")?.why ?? ""), "响得比这台电脑自己的参照线多：要先调");
    must(authorDetections({ intel, history: { ...quiet, auth: spray, ledgerDaily: Array.from({ length: 14 }, () => 1) }, available: logs }).proposals.find((entry) => entry.id === "password-spray-then-success")?.rating === "ready", "参照线跟着这台电脑自己的值守走");
    must(calm.turnedDown.length === 1 && /curl/.test(calm.turnedDown[0].title), "只凭普通工具的默认值就报的规则，不起草");
    const row = (id: string) => calm.coverage.find((entry) => entry.technique === id)?.state;
    must(row("T1110.003") === "covered" && row("T1505.003") === "proposed" && row("T1003.008") === "proposed", "覆盖表：已经在看、起草了、没办法，分得清");
    for (const proposal of calm.proposals) {
      must(/^title: /m.test(proposal.sigma) && /^logsource:/m.test(proposal.sigma) && /^detection:/m.test(proposal.sigma) && /condition: /.test(proposal.sigma) && /^level: (low|medium|high)$/m.test(proposal.sigma) && /status: experimental/.test(proposal.sigma), `草稿是完整的 Sigma 规则：${proposal.id}`);
      must(proposal.benign.length > 0 && proposal.limits.length > 0 && proposal.techniques.every((id) => ids.includes(id)), `每条草稿都说了会误报什么、看不到什么：${proposal.id}`);
    }
    must(BUILT_IN.every((entry) => entry.techniques.every((id) => techniqueById(id) !== null)), "Athena 已有的检测对应的技术都在表里");
    const auth = parseAuthEvents(["Dec  1 02:59:01 host sshd[1]: Failed password for invalid user admin from 203.0.113.9 port 22 ssh2", "2026-12-01T02:59:30.123456+00:00 host sshd[2]: Accepted publickey for owner from 198.51.100.4 port 51000 ssh2", "Dec  1 02:59:40 host sudo: pam_unix(sudo:session): session opened"], now);
    must(auth.length === 2 && auth[0].ok === false && auth[0].user === "admin" && auth[0].source === "203.0.113.9" && auth[1].ok === true && Math.abs(auth[1].at - Date.parse("2026-12-01T02:59:30Z")) < 2000, "登录日志的两种时间写法都读得懂，别的行不读");
    const web = parseAccessLog(['203.0.113.7 - - [01/Dec/2026:02:00:00 +0000] "GET /wp-login.php?x=1 HTTP/1.1" 404 153 "-" "artex-enrich/1.0"', "not a log line", '198.51.100.4 - frank [01/Dec/2026:02:00:01 +0000] "POST /login HTTP/1.1" 200 12']);
    must(web.length === 2 && web[0].path === "/wp-login.php" && web[0].status === 404 && web[0].agent === "artex-enrich/1.0" && web[1].path === "/login" && web[1].status === 200 && web[1].agent === "", "访问日志读得懂，带用户代理的和不带的两种格式");
    const sshd = (message: string) => `Dec  1 02:59:01 host sshd[77]: ${message}`;
    const more = parseAuthEvents([sshd("Invalid user oracle from 203.0.113.9 port 40022"), sshd("pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=203.0.113.9  user=root"), sshd("Connection closed by authenticating user git 203.0.113.9 port 40100 [preauth]"), sshd("error: maximum authentication attempts exceeded for invalid user test from 203.0.113.9 port 40200 ssh2 [preauth]"), "Dec  1 02:59:02 host sshd-session[78]: Accepted password for owner from 198.51.100.4 port 51000 ssh2", sshd("Received disconnect from 203.0.113.9 port 40022:11: Bye Bye [preauth]"), sshd("Invalid user a b from 203.0.113.9 port 1")], now);
    must(more.length === 5 && more.filter((entry) => !entry.ok).map((entry) => entry.user).join() === "oracle,root,git,test" && more[4].ok && more[4].user === "owner" && more.every((entry) => /^[0-9.]+$/.test(entry.source)), "sshd 的几种失败写法（Invalid user、PAM、preauth、次数超限）和新版的进程名都读得懂；别的行不读");
    must(manyAccountsAtOnce(parseAuthEvents(Array.from({ length: 12 }, (_, index) => sshd(`Invalid user guest${index} from 203.0.113.9 port ${40000 + index}`)), now), now).alerts.length === 1, "十二行 Invalid user：读得出十二个账户，那一分钟算数");
    // 日志里有对方选的字（账户名、请求的路径）。专门写来拖慢解析的行，不能比别的行贵。
    const hostileStart = Date.now();
    parseAuthEvents(Array.from({ length: 60_000 }, () => `Dec  1 02:59:01 host sshd[1]: ${"Invalid user ".repeat(44)}`.slice(0, 599)), now);
    parseAccessLog(Array.from({ length: 60_000 }, () => `203.0.113.7 - - [01/Dec/2026:02:00:00 +0000] "GET ${"a".repeat(3900)}`));
    must(Date.now() - hostileStart < 4000, "专门写来拖慢的日志行：两种解析都在几秒内做完");
    must(authorDetections({ intel, history: { ...quiet, authDays: 2.96 }, available: logs }).proposals.find((entry) => entry.id === "password-spray-then-success")?.rating === "review" && authorDetections({ intel, history: { ...quiet, authDays: 3 }, available: logs }).proposals.find((entry) => entry.id === "password-spray-then-success")?.rating === "ready", "三天这条线按量出来的天数算，不按显示出来的算：2.96 天还是不够");
    const asleep = authorDetections({ intel, history: { ...quiet, watching: { watch: false, door: false } }, available: logs });
    const asleepRow = (id: string) => asleep.coverage.find((entry) => entry.technique === id)?.state;
    must(asleepRow("T1110.003") === "proposed" && asleep.coverage.some((entry) => entry.state === "idle") && !asleep.coverage.some((entry) => entry.state === "covered") && /会看、但现在没在看/.test(asleep.summary) && /会看，但现在没在看/.test(reportDetections(asleep)), "值守和门口都没在跑：不说「已经在看」，说「会看，但现在没在看」");
    const halfAwake = authorDetections({ intel, history: { ...quiet, watching: { watch: true, door: false } }, available: logs });
    must(halfAwake.coverage.find((entry) => entry.technique === "T1110.003")?.state === "covered", "值守在跑：它看的那几项照常算已经在看");

    const doorToday = Math.floor(now / DAY);
    const doorDays = authorDetections({ intel, history: { ...quiet, door: [{ day: doorToday, minutes: 4, n: 30, d: 3, ax: 2, nm: 5, au: 1, bursts: 1 }, { day: doorToday + 3, minutes: 9, n: 999, d: 999, ax: 999, nm: 999, au: 0, bursts: 9 }, { day: doorToday - 20, minutes: 9, n: 999, d: 999, ax: 999, nm: 999, au: 0, bursts: 9 }] }, available: logs }).door;
    must(doorDays?.requests === 30 && doorDays.decoys === 3 && doorDays.framework === 2 && doorDays.fetch === 5 && doorDays.bursts === 1, "门口的合计只数这十四天里的日子；框架的用户代理和取网页工具的默认值分开数");

    // ── 5. 第四站：排序 ──
    must(scoreOf({ impact: 3, likelihood: 3, usedByThreat: true, reachable: true, onHighPath: true }) === 13 && scoreOf({ impact: 2, likelihood: 2, usedByThreat: false, reachable: false, onHighPath: false }) === 4, "分数是影响乘可能，报告用得到加三，在高影响路径上加一");
    const risk = (score: number, used = true): Risk => ({ rank: 1, title: "x", score, factors: { impact: 3, likelihood: 3, usedByThreat: used, reachable: false, onHighPath: false }, affected: "", why: "", fix: "", techniques: [] });
    must(verdictOf([risk(12), risk(9), risk(9)], true) === "significantly-exposed" && verdictOf([risk(12), risk(9)], true) === "exposed" && verdictOf([risk(8), risk(13, false)], true) === "nothing-found" && verdictOf([], false) === "could-not-be-read", "结论的规则写在代码里，照着算得出来");
    const posture = prioritise({ intel, recon, detections: calm, basics, portsRead: true });
    must(posture.risks.length >= 4 && posture.risks.every((entry, index) => index === 0 || posture.risks[index - 1].score >= entry.score) && posture.risks[0].factors.usedByThreat, "风险按分数从高到低排，报告用得到的在前");
    must(posture.verdict === "significantly-exposed" && /显著暴露/.test(posture.summary), "三项报告用得到的风险都在九分以上：显著暴露");
    // 没有报告：没有「报告用得到」这回事，所有风险都数，线各低三分。
    must(verdictOf([risk(9, false), risk(6, false), risk(6, false)], true, false) === "significantly-exposed" && verdictOf([risk(6, false), risk(4, false)], true, false) === "exposed" && verdictOf([risk(4, false)], true, false) === "nothing-found" && verdictOf([risk(9, false)], true, true) === "nothing-found", "没有报告时结论照所有风险算，同一条线去掉报告加的三分");
    const noReport = prioritise({ intel: { ...intel, techniques: [] }, recon, detections: { ...calm, coverage: [] }, basics, portsRead: true });
    must(noReport.risks.length >= 3 && noReport.risks.every((entry) => !entry.factors.usedByThreat) && noReport.verdict !== "nothing-found" && !/一份报告/.test(noReport.summary) && /平时的顺序/.test(noReport.relevance), "没有报告也排得出顺序、下得了结论，不说成「没有发现」");
    const unchecked = prioritise({ intel, recon: assessExposure({ intel, exposure: exposureOf([]), host: { ...HOST, privateKeys: { count: 0, loose: 0 }, cloudFiles: [] }, basics: null }), detections: { ...calm, coverage: [] }, basics: null, portsRead: true });
    must(unchecked.verdict === "could-not-be-read" && unchecked.unread.some((line) => /体检这次没有读到/.test(line)), "体检没读到：单子是空的也不下「没有发现」的结论");
    must(prioritise({ intel, recon, detections: asleep, basics, portsRead: true }).unread.some((line) => /没在运行/.test(line)), "会看、但没在看的技术，在排序里单独说一句");
    const blind = prioritise({ intel, recon: unread, detections: calm, basics: basicsOf([item("exposure", "unknown"), item("patch", "unknown")]), portsRead: false });
    must(blind.unread.length >= 3 && blind.verdict !== "nothing-found" && /不能当成/.test(blind.summary), "读不到的单独列出，不当成低风险，也不下「没有发现」的结论");

    // ── 6. 剧本和会话 ──
    const sources = { exposure: async () => exposureOf(open), host: async () => HOST, basics: async () => basics, history: async () => ({ history: quiet, available: logs }), wsl: false };
    const dry = await runPlaybook({ prisma: live, name: "protect-against-a-threat", text: REPORT_EN, sources, persist: false });
    must(dry.id === null && dry.status === "completed" && dry.steps.length === 4 && dry.steps.every((step) => step.status === "completed") && dry.verdict === "significantly-exposed", "四站依次做完；不写账本的时候什么都不写");
    must(Object.keys(dry.glance).length === 4 && /没有改动这台电脑/.test(speakGlance(dry)) && /显著暴露/.test(speakGlance(dry)), "一眼看完：每站一栏，并说明没有动任何东西");
    const notReport = await runPlaybook({ prisma: live, name: "protect-against-a-threat", text: "今天天气不错，我去公园走了走，回来之后喝了一杯茶，然后看了一会儿书，没有什么特别的事情发生，晚饭吃了面条。明天打算去买菜，顺便把自行车修一修，周末和朋友约了去爬山，希望不要下雨。", sources, persist: false });
    must(notReport.status === "ended_with_failures" && notReport.steps.length === 1 && notReport.verdict === null, "不是威胁报告的文字：第一站就说读不出来，后面不做");
    const weather = await runPlaybook({ prisma: live, name: "protect-against-a-threat", text: "Weather notice for the coast. Heavy Rain is expected through the night and a Flash Flood watch is in effect until morning. Travel only if needed.", sources, persist: false });
    must(weather.status === "ended_with_failures" && weather.steps.length === 1, "一则天气通知不是威胁报告：名字像行为人也不算，第一站就停");
    const named = await runPlaybook({ prisma: live, name: "extract-threat-intelligence", text: REPORT_EN, title: "https://login.example-portal.com/reset?u=owner \u001b[5m urgent advisory", sources, persist: false });
    must(!/https?:\/\/|\u001b/.test(named.title) && /hxxps:\/\/login/.test(named.title) && !/\u001b/.test(speakGlance(named)), "会话的名字（会出现在对话、终端和治理列表里）也收拾过：没有能点的网址，没有控制字符");
    let refused = false;
    await runPlaybook({ prisma: live, name: "protect-against-a-threat", text: "太短", sources, persist: false }).catch(() => (refused = true));
    must(refused, "要报告的剧本没给报告：不跑");
    const paths = await runPlaybook({ prisma: live, name: "identify-attack-paths", sources, persist: false });
    must(paths.status === "completed" && paths.steps.length === 1 && paths.steps[0].station === "recon" && /够得到/.test(paths.steps[0].report), "不用报告的剧本：盘点攻击路径");
    // 剧本叫体检的时候说的是「只看」：不布置诱饵文件，不给等着的更新开始计时，什么文件都不留。
    const lookState = path.join(tmp, "look-only-state");
    const lookDocs = path.join(tmp, "look-only-docs");
    await mkdir(lookDocs, { recursive: true });
    const looked0 = await runBasics({ prisma: live, root: tmp, env: { ATHENA_CANARY_DIRS: lookDocs }, stateDir: lookState, front: null, wsl: false, persist: false, observe: true, auditHome: path.join(tmp, "no-audit-runs"), sources: { exposure: async () => exposureOf(open), patch: async () => ({ source: "apt", pending: 3, pendingSecurity: 1, lastPatchedAt: null, daysSincePatch: 5, indexAgeDays: 1, autoUpdate: true, rebootPending: false, waitingNames: ["openssl=3.0.2"], note: "sample" }) } });
    must(looked0.items.length >= 8 && (await readdir(lookState).catch(() => [])).length === 0 && (await readdir(lookDocs)).length === 0 && /还没有布置/.test(looked0.items.find((entry) => entry.id === "canary")?.summary ?? ""), "只看不动的体检：状态目录和你列的文件夹里一个文件也不多");
    must(/observe: true/.test(await readFile(path.join(__dirname, "..", "src", "lib", "os", "playbook", "index.ts"), "utf8")), "剧本用的就是只看不动的体检");
    must(PLAYBOOKS.length === 6 && PLAYBOOKS.every((entry) => entry.stations.length >= 1) && PLAYBOOKS.filter((entry) => entry.needsReport).length === 3, "六个剧本，其中三个要报告");

    // 会话写进账本：在账本的临时副本上做
    const liveFile = (await live.$queryRawUnsafe<{ file: string }[]>("PRAGMA database_list")).find((entry) => entry.file)?.file;
    must(liveFile, "找不到账本文件");
    const copy = path.join(tmp, "ledger-copy.db");
    await copyFile(liveFile, copy);
    prisma = new PrismaClient({ datasources: { db: { url: `file:${copy}` } } });
    const tables = await prisma.$queryRawUnsafe<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'PlaybookSession'");
    if (!tables.length) {
      // A ledger from before this feature: the migration is applied to the copy, as `npm run setup` does to the ledger itself.
      const sql = await readFile(path.join(__dirname, "..", "prisma", "migrations", "20261201100000_playbooks", "migration.sql"), "utf8");
      for (const statement of sql.split(/;\s*\n/).map((part) => part.replace(/^--.*$/gm, "").trim()).filter(Boolean)) await prisma.$executeRawUnsafe(statement);
    }
    await prisma.playbookSession.deleteMany();
    const before = await prisma.governanceProposal.count();
    const kept = await runPlaybook({ prisma, name: "protect-against-a-threat", text: REPORT_EN, title: "自检用的报告", sources, stateDir: tmp });
    const stored = await prisma.playbookSession.findUnique({ where: { id: kept.id ?? "" }, include: { steps: { orderBy: { ordinal: "asc" } } } });
    must(stored && stored.status === "completed" && stored.verdict === "significantly-exposed" && stored.steps.length === 4 && stored.steps.every((step) => step.status === "completed" && step.report.length > 100), "会话和四站的报告写进账本");
    must(stored.title === "自检用的报告" && stored.inputChars === REPORT_EN.length && /^[0-9a-f]{64}$/.test(stored.inputSha) && stored.excerpt.length <= 300 && !/https?:\/\//.test(stored.excerpt), "账本里只留题目、长度、哈希和一小段摘录，不留整篇文章");
    must(kept.proposalMade && (await prisma.governanceProposal.count()) === before + 1 && (await prisma.governanceProposal.findFirst({ where: { kind: "detection-drafts" } }))?.status === "pending", "起草的检测作为一条待决提案交给人，不启用");
    const again = await runPlaybook({ prisma, name: "protect-against-a-threat", text: REPORT_EN, title: "自检用的报告", sources, stateDir: tmp });
    must(!again.proposalMade && (await prisma.governanceProposal.count()) === before + 1 && (await prisma.playbookSession.count()) === 2, "同一份报告再跑一次：多一条会话，不多一条提案");
    must((await prisma.auditEvent.count({ where: { action: "playbook_run" } })) === 2, "每次会话在审计账本里记一行");
    must((await prisma.systemState.findUnique({ where: { id: 1 } }))?.catalogSize === 15, "动作清单还是十五个");

    // ── 7. 门口 ──
    must(doorWatch.decoyKind("/.env") === "env" && doorWatch.decoyKind("/WP-Login.php") === "login" && doorWatch.decoyKind("/admin/") === "admin" && doorWatch.decoyKind("/admin///") === "admin" && doorWatch.decoyKind("/basics") === null && doorWatch.decoyKind("/api/bot") === null && doorWatch.decoyKind("/") === null, "诱饵地址按整条路径认，Athena 自己的地址不是诱饵");
    const longStart = Date.now();
    must(doorWatch.decoyKind(`/${"/".repeat(15_000)}x`) === null && Date.now() - longStart < 200, "很长的路径不比对，也不在一长串斜杠上来回走");
    const real = new Set<string>(["/"]);
    let rootWildcard = false;
    const walk = async (dir: string, prefix: string) => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const group = /^\(.*\)$/.test(entry.name);
        // A dynamic segment at the first level would answer every address, the decoys among them.
        if (!group && prefix === "" && entry.name.startsWith("[")) rootWildcard = true;
        const next = group ? prefix : `${prefix}/${entry.name}`;
        if (!group) real.add(next.toLowerCase());
        await walk(path.join(dir, entry.name), next);
      }
    };
    await walk(path.join(__dirname, "..", "src", "app"), "");
    const publicFiles = await readdir(path.join(__dirname, "..", "public")).catch(() => [] as string[]);
    must([...doorWatch.DECOYS.keys()].every((decoy) => !real.has(decoy) && !publicFiles.includes(decoy.slice(1))) && !rootWildcard, "没有一个诱饵地址和 Athena 真的页面、接口或静态文件重名，第一层也没有通配的页面");
    must(doorWatch.agentFamily("artex-enrich/1.0") === "framework" && doorWatch.agentFamily("norma/0.4") === "fetch" && doorWatch.agentFamily("curl/8.5.0") === "automation" && doorWatch.agentFamily("Mozilla/5.0 (X11)") === "browser" && doorWatch.agentFamily("") === "none" && doorWatch.agentFamily("my-artex-enrich/1.0") === "other", "用户代理按开头认，普通工具的默认值只算数量");
    let clock = now;
    const queued: (() => void)[] = [];
    const door = doorWatch.createDoorWatch({ file: null, now: () => clock, delay: (_ms, run) => queued.push(run), random: () => 0.25 });
    const first = door.arrive({ pathname: "/.env", userAgent: "curl/8.5.0" });
    must(first.action === "decoy" && first.kind === "env" && first.delayMs === 3000 && (first.body ?? "").includes(door.token()) && /^[0-9a-f]{24}$/.test(door.token()), "诱饵地址：慢慢回一张带着本机专属假凭据的假页面，拖多久不成规律");
    must(["env", "git", "login", "admin", "api", "status"].every((kind) => !/athena/i.test(JSON.stringify(doorWatch.fakeBody(kind, "0".repeat(24))))), "六种假页面都不说这是谁的门");
    for (let index = 0; index < 7; index += 1) door.arrive({ pathname: "/admin", userAgent: "x" });
    must(door.waiting() === 8 && door.arrive({ pathname: "/login", userAgent: "x" }).action === "decoy-busy", "同时拖着的假页面最多八个，再多的直接回没有");
    let sent = 0;
    door.tarpit(first, () => (sent += 1));
    queued.forEach((run) => run());
    must(sent === 1 && door.waiting() === 7, "拖够了时间才回，回完让出位置");
    must(door.arrive({ pathname: "/", userAgent: "artex-enrich/1.0" }).action === "refuse" && door.arrive({ pathname: "/", userAgent: "artex-enrich/1.0", answer: false }).action === "pass" && door.arrive({ pathname: "/.env", userAgent: "x", answer: false }).action === "pass", "攻击框架默认的用户代理被拒绝；关掉诱饵以后只记不拦");
    must(door.snapshot().signs["framework-agent"].answered === false && door.snapshot().signs.decoy.answered === false, "记录里写着当时是回应了，还是只记了数");
    // 带着框架默认用户代理、又只请求诱饵地址的：两种迹象都记，照样拖着它。
    const both = doorWatch.createDoorWatch({ file: null, now: () => clock, delay: () => undefined });
    must(both.arrive({ pathname: "/.env", userAgent: "artex-enrich/1.0" }).action === "decoy" && both.snapshot().signs.decoy.count === 1 && both.snapshot().signs["framework-agent"].count === 1, "框架的用户代理去敲诱饵地址：两种迹象都记");
    // 假凭据被带回来的几种样子。
    const token = door.token();
    const honey = () => door.snapshot().signs.honeytoken?.count ?? 0;
    must(honey() === 0 && door.arrive({ pathname: "/api/status", url: `/api/status?key=act_${token}`, userAgent: "x" }).action === "pass" && honey() === 1, "假凭据在地址里被带回来：记下");
    door.arrive({ pathname: "/", authorization: `Bearer act_${token}` });
    door.arrive({ pathname: "/", authorization: `Basic ${Buffer.from(`app:${token.slice(0, 12)}`).toString("base64")}` });
    door.arrive({ pathname: "/", cookie: `session=${token.toUpperCase()}` });
    door.arrive({ pathname: "/", apiKey: token });
    door.carried(`user=app&password=${token.slice(0, 12)}`);
    must(honey() === 6, "Bearer、Basic 里的那半串口令、大写、Cookie、x-api-key、发给诱饵表单的内容：都认得出");
    door.arrive({ pathname: "/", url: "/?key=act_0123456789abcdef01234567", authorization: "Basic not-base64!!", cookie: "a=b" });
    door.carried("user=app&password=wrong");
    must(honey() === 6, "别的字符串不算");
    must(!door.snapshot().signs.burst, "还没有突发");
    // 突发看的是任意六十秒，不是钟面上的一分钟；一百二十个请求在 :50 到，错误在 :01 才回完，也算。
    const sliding = doorWatch.createDoorWatch({ file: null, now: () => clock, delay: () => undefined });
    clock = Date.parse("2026-12-01T03:00:50Z");
    for (let index = 0; index < 120; index += 1) sliding.arrive({ pathname: `/probe-${index}`, userAgent: "x" });
    clock += 11_000;
    for (let index = 0; index < 120; index += 1) sliding.leave(404);
    must(sliding.snapshot().signs.burst?.count === 1 && sliding.snapshot().days[0].bursts === 1 && sliding.snapshot().days[0].minutes === 1, "跨过整分钟的一批：记一次突发；回应不另开一分钟");
    clock += 30_000;
    for (let index = 0; index < 120; index += 1) {
      sliding.arrive({ pathname: `/again-${index}`, userAgent: "x" });
      sliding.leave(404);
    }
    must(sliding.snapshot().signs.burst?.count === 1, "同一个六十秒不记两次");
    clock += 61_000;
    for (let index = 0; index < 120; index += 1) {
      sliding.arrive({ pathname: `/later-${index}`, userAgent: "x" });
      sliding.leave(404);
    }
    must(sliding.snapshot().signs.burst?.count === 2, "一分钟以后又来一批：再记一次");
    for (let index = 0; index < 300; index += 1) sliding.arrive({ pathname: "/same", userAgent: "x" });
    for (let index = 0; index < 300; index += 1) sliding.leave(200);
    clock += 61_000;
    for (let index = 0; index < 300; index += 1) {
      sliding.arrive({ pathname: "/same", userAgent: "x" });
      sliding.leave(404);
    }
    must(sliding.snapshot().signs.burst?.count === 2, "同一个地址反复出错不是突发：要一百个不同的路径");
    // 一分钟里诱饵请求超过一百二十个：不再拖，直接回没有。
    const hammer = doorWatch.createDoorWatch({ file: null, now: () => clock, delay: (_ms, run) => run() });
    let tarpitted = 0;
    let turnedAway = 0;
    for (let index = 0; index < 130; index += 1) {
      const answer = hammer.arrive({ pathname: "/.env", userAgent: "x" });
      if (answer.action === "decoy") {
        tarpitted += 1;
        hammer.tarpit(answer, () => undefined);
      } else if (answer.action === "decoy-busy") turnedAway += 1;
    }
    must(tarpitted === 120 && turnedAway === 10, "一分钟里最多拖一百二十个");
    const snap = door.snapshot();
    must(snap.signs.decoy.count >= 9 && snap.signs["framework-agent"].count === 2, "每一种迹象各记各的次数");
    must(!/probe-|\.env|artex|curl|app:|session=/i.test(JSON.stringify({ ...snap, token: "" }).replace(token, "")) && snap.days.length === 1 && snap.days[0].n >= 18 && snap.days[0].d >= 9 && snap.days[0].ax === 2, "记录里只有每天的数量和时间：对方发来的路径、用户代理和标头一个字都不留");
    must(JSON.stringify(snap).length < 600, "记录按天汇总，只有几百个字节");

    // 写盘：第一次立刻写，五秒之内的攒着，到点由定时器写；写不成的留着再写。
    let wall = 1_000_000;
    const armed: { ms: number; run: () => void }[] = [];
    const timer = { set: (ms: number, run: () => void) => armed.push({ ms, run }), clear: () => undefined };
    const throttled = path.join(tmp, "door-throttle.json");
    const busy = doorWatch.createDoorWatch({ file: throttled, now: () => now, delay: () => undefined, wall: () => wall, timer });
    for (let index = 0; index < 500; index += 1) busy.arrive({ pathname: "/.env", userAgent: "x" });
    const onDisk = JSON.parse(await readFile(throttled, "utf8")) as DoorRecord;
    must(onDisk.signs.decoy.count === 1 && armed.some((entry) => entry.ms === 5000), "五百个诱饵请求只立刻写了一次盘，其余的等五秒");
    wall += 5000;
    armed.filter((entry) => entry.ms === 5000).forEach((entry) => entry.run());
    const afterTimer = JSON.parse(await readFile(throttled, "utf8")) as DoorRecord;
    must(afterTimer.signs.decoy.count === 500 && afterTimer.days[0].d === 500, "五秒到了，攒着的一起写下");
    const reopened = doorWatch.createDoorWatch({ file: throttled, now: () => now, delay: () => undefined, wall: () => wall, timer });
    must(reopened.token() === busy.token() && reopened.snapshot().signs.decoy.count === 500 && reopened.snapshot().days[0].d === 500, "重启以后记录和这台机器专属的假凭据都还在");
    await writeFile(path.join(tmp, "not-a-folder"), "x");
    const armedBefore = armed.length;
    const stuck = doorWatch.createDoorWatch({ file: path.join(tmp, "not-a-folder", "door-watch.json"), now: () => now, delay: () => undefined, wall: () => wall, timer });
    must(stuck.arrive({ pathname: "/.env", userAgent: "x" }).action === "decoy" && armed.slice(armedBefore).some((entry) => entry.ms === 30_000), "写不成盘：门照常回应，没写下的留着，半分钟后再试");
    // 同一个账户的两个服务共用一份记录：谁也不把对方记下的迹象写没。
    const shared = path.join(tmp, "door-shared.json");
    const serverA = doorWatch.createDoorWatch({ file: shared, now: () => now, delay: () => undefined, wall: () => wall, timer });
    const serverB = doorWatch.createDoorWatch({ file: shared, now: () => now, delay: () => undefined, wall: () => wall, timer });
    serverA.arrive({ pathname: "/.env", userAgent: "x" });
    serverB.arrive({ pathname: "/", userAgent: "x" });
    serverB.save();
    must((JSON.parse(await readFile(shared, "utf8")) as DoorRecord).signs.decoy?.count === 1, "另一个服务随后写盘，前一个记下的迹象还在");

    // 记录放在别的程序也能写的文件夹里：读回来的东西要核对。
    const today = Math.floor(now / 86_400_000);
    const forgedFile = path.join(tmp, "door-forged.json");
    await writeFile(forgedFile, JSON.stringify({ version: 2, token: "f".repeat(24), days: [...Array.from({ length: 28 }, (_, index) => ({ day: today + 1 + index, minutes: 5, n: 5, d: 5, ax: 5, nm: 0, au: 0, bursts: 5 })), { day: today, minutes: 1e308, n: 3, d: -4, ax: 2.5, nm: 0, au: 0, bursts: 0 }, { day: today - 40, minutes: 1, n: 1, d: 1, ax: 0, nm: 0, au: 0, bursts: 0 }], signs: { decoy: { count: 1e300, last: now + 86_400_000 }, burst: { count: -3, last: now - 1000 }, honeytoken: { count: 2, last: "soon" }, __proto__: { count: 1, last: now } } }));
    const forgedLoad = doorWatch.createDoorWatch({ file: forgedFile, now: () => now, delay: () => undefined, wall: () => wall, timer }).snapshot();
    must(forgedLoad.days.length === 1 && forgedLoad.days[0].day === today && forgedLoad.days[0].n === 3 && forgedLoad.days[0].minutes === 0 && forgedLoad.days[0].d === 0 && forgedLoad.days[0].ax === 0 && !forgedLoad.signs.decoy && forgedLoad.signs.burst?.count === 1 && !forgedLoad.signs.honeytoken, "被人改过的记录：未来的日子、太久以前的日子、离谱的数、还没到的时间都不收");
    await writeFile(path.join(tmp, "door-large.json"), `{"token":"${"a".repeat(24)}","pad":"${"x".repeat(70_000)}"}`);
    must(doorWatch.createDoorWatch({ file: path.join(tmp, "door-large.json"), now: () => now, delay: () => undefined, wall: () => wall, timer }).token() !== "a".repeat(24), "比一份记录大得多的文件不读");
    const pipeDir = path.join(tmp, "pipe-state");
    await mkdir(pipeDir, { recursive: true });
    let pipeMade = false;
    try {
      if (process.platform !== "win32") {
        execFileSync("mkfifo", [path.join(pipeDir, "door-watch.json")], { stdio: "ignore", timeout: 5000 });
        pipeMade = true;
      }
    } catch {
      // No mkfifo on this system: the case cannot be made here.
    }
    if (pipeMade) {
      const pipeStart = Date.now();
      const piped = doorWatch.createDoorWatch({ file: path.join(pipeDir, "door-watch.json"), now: () => now, delay: () => undefined, wall: () => wall, timer });
      must(/^[0-9a-f]{24}$/.test(piped.token()) && (await readDoorSigns(pipeDir, now)).length === 0 && Date.now() - pipeStart < 3000, "记录的位置上是一根管道：不去读它，启动和值守都不会卡住");
    }

    // 从记录到发现：一小时算一次，过了多久都要说一次，说过的不再说。
    // The clock of this check stands exactly on an hour, so "thirty seconds ago" is the hour before: the hour is taken from the sign's own time.
    const hour = Math.floor((now - 30_000) / DOOR_BUCKET_MS);
    const doorFile = path.join(tmp, "door-watch.json");
    await writeFile(doorFile, JSON.stringify({ version: 2, token: "0".repeat(24), days: [], signs: { decoy: { count: 3, last: now - 60_000, answered: false }, honeytoken: { count: 1, last: now - 30_000 }, burst: { count: 1, last: now - 3 * 3_600_000 }, "framework-agent": { count: 1, last: now + 3_600_000 }, other: { count: 9, last: now } } }));
    const signs = await readDoorSigns(tmp, now);
    must(signs.map((entry) => entry.sign).join() === "honeytoken,burst,decoy" && signs.find((entry) => entry.sign === "decoy")?.answered === false && signs.find((entry) => entry.sign === "burst")?.answered === true, "几小时前没人读到的迹象照样算；时间在未来的和不认识的种类不算");
    await writeFile(path.join(pipeDir, "old.json"), "");
    const oldDir = path.join(tmp, "old-state");
    await mkdir(oldDir, { recursive: true });
    await writeFile(path.join(oldDir, "door-watch.json"), JSON.stringify({ signs: { decoy: { count: 1, last: now - 15 * 86_400_000 } } }));
    must((await readDoorSigns(oldDir, now)).length === 0, "十四天以前的是历史，不当新的事说");
    const decisions = decideDoor(signs, now);
    must(decisions.length === 3 && decisions[0].signature === `door:honeytoken:${hour}` && decisions[0].subject === `honeytoken:${hour}` && decisions[0].slug === "phish-antibody" && decisions[1].slug === "antibody-plane" && decisions.every((entry) => entry.blockIp === null && /没有改动任何东西/.test(entry.fact)), "门口的发现落到已有的模块上，名字里带着是哪一个小时");
    must(/最后一次在/.test(decisions[1].fact) && !/最后一次在/.test(decisions[0].fact) && decisions[2].counted === true && /只记了数/.test(decisions[2].fact) && !/慢慢回了它/.test(decisions[2].fact) && !decisions[0].counted, "不是刚才的事，说出是什么时候；当时只记了数的，照实说");
    must(decideDoor([{ sign: "decoy", count: 1, last: now, answered: true }], now)[0].fact.includes("慢慢回了它") && decideDoor([{ sign: "framework-agent", count: 1, last: now, answered: false }], now)[0].fact.includes("只记了数"), "回应了和只记了数，说的是两句话");
    for (const decision of decisions) {
      const actuator = artexActuatorFor({ policy: decision.policy, slug: decision.slug });
      must((CLOSED_ACTUATORS as readonly string[]).includes(actuator) && reviewCall(actuator).allow, `门口的发现用的是十五个动作里的：${actuator}`);
      // 落到哪一个动作是定下来的：假凭据被带回来是「隔离入站渠道」，其余是「提高蜜标密度」。
      must(actuator === (doorSignOf(decision.subject) === "honeytoken" ? "inbound_isolate" : "deception_density"), `门口的发现落到说好的那个动作上：${decision.subject}`);
    }
    must(doorHoldsOutbound(`honeytoken:${hour}`) && !doorHoldsOutbound(`decoy:${hour}`) && !doorHoldsOutbound(`burst:${hour}`) && !doorHoldsOutbound(`framework-agent:${hour}`) && doorSignOf("x:1") === null, "只有假凭据被用了才暂停对外模型调用：别的三种，浏览器里随便一个网页都能触发");
    must((await readDoorSigns(path.join(tmp, "nowhere"), now)).length === 0, "没有记录就是没有发现");
    const savedState = { XDG_STATE_HOME: process.env.XDG_STATE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };
    try {
      process.env.XDG_STATE_HOME = path.join(tmp, "door-claims");
      delete process.env.LOCALAPPDATA;
      const sig = `door:decoy:${hour}`;
      must((await claimBreaker(sig, now)) === true && (await claimBreaker(sig, now + 60_000)) === false && (await claimBreaker(sig, now + 13 * 3_600_000)) === false && (await isQuiet(sig, now + 13 * 86_400_000)) === true, "同一个小时的同一种迹象只说一次，十三小时、十三天以后也不重说");
      must((await claimBreaker(`door:decoy:${hour + 1}`, now + 3_600_000)) === true && (await claimBreaker(`door:honeytoken:${hour}`, now)) === true, "换了一个小时再出现，或者是另一种迹象：再说一次");
      must((await claimBreaker(`told:door:burst:${hour}`, now)) === true && (await claimBreaker(`door:burst:${hour}`, now + 11 * 60_000)) === true && (await claimBreaker(`told:door:burst:${hour + 2}`, now + 2 * 3_600_000)) === true, "杀开关按着时只说过一次的，松开以后照样落刀；两小时后再出现，照样再说");
    } finally {
      if (savedState.XDG_STATE_HOME === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = savedState.XDG_STATE_HOME;
      if (savedState.LOCALAPPDATA !== undefined) process.env.LOCALAPPDATA = savedState.LOCALAPPDATA;
    }
    const noticeFile = path.join(tmp, "unseen-notices.json");
    const decoySig = findingSig(`door:decoy:${hour}`);
    const notice = await queueNotice(noticeFile, { kind: "door", cut: true, subject: `decoy:${hour}`, sig: decoySig });
    must(notice && /诱饵地址/.test(speakNotice(notice, { sigs: [decoySig] })) && /账本里记了一行/.test(speakNotice(notice, { sigs: [decoySig] })) && !/暂停了对外模型调用/.test(speakNotice(notice, { sigs: [decoySig] })) && /可疑的请求/.test(speakNotice(notice, {})) && !/诱饵地址/.test(speakNotice(notice, {})), "门口的事也先记后说；账本不认得的，只说固定的一句");
    const laterNotice = await queueNotice(noticeFile, { kind: "door", cut: true, subject: `decoy:${hour + 5}`, sig: findingSig(`door:decoy:${hour + 5}`) });
    must(laterNotice && notice && laterNotice.id !== notice.id, "几小时后又出现的同一种迹象是另一件事，不并进先前那一件");
    const honeySig = findingSig(`door:honeytoken:${hour}`);
    const honeyNotice = await queueNotice(noticeFile, { kind: "door", cut: true, subject: `honeytoken:${hour}`, sig: honeySig });
    must(honeyNotice && /假凭据/.test(speakNotice(honeyNotice, { sigs: [honeySig] })) && /暂停了对外模型调用/.test(speakNotice(honeyNotice, { sigs: [honeySig] })), "假凭据被用了：事后说的是暂停过对外模型调用");
    const agentSig = findingSig(`door:framework-agent:${hour}`);
    const countedNotice = await queueNotice(noticeFile, { kind: "door", cut: true, subject: `framework-agent:${hour}`, block: "skipped", sig: agentSig });
    const countedSaid = countedNotice ? speakNotice(countedNotice, { sigs: [agentSig] }) : "";
    must(/只记了数/.test(countedSaid) && !/已经拒绝/.test(countedSaid), "关着诱饵时记下的事，事后说的也是「只记了数」");
    const forged = await queueNotice(noticeFile, { kind: "door", cut: true, subject: "/.env?<script>", sig: findingSig("door:x") });
    must(forged && forged.subject === undefined, "门口这一类的主体只能是四个固定的词加一个小时数");

    // 前置服务器里的接法：用替身走一遍，不开端口。
    type FakeResponse = EventEmitter & { statusCode: number; headers: Record<string, string>; body: string; writableEnded: boolean; destroyed: boolean; setHeader: (name: string, value: string) => void; removeHeader: (name: string) => void; writeHead: (status: number, headers?: Record<string, string>) => void; end: (body?: string) => void };
    const response = (): FakeResponse => {
      const res = new EventEmitter() as FakeResponse;
      Object.assign(res, { statusCode: 200, headers: {}, body: "", writableEnded: false, destroyed: false });
      res.setHeader = (name, value) => void (res.headers[name.toLowerCase()] = String(value));
      res.removeHeader = (name) => void delete res.headers[name.toLowerCase()];
      res.writeHead = (status, headers) => {
        res.statusCode = status;
        for (const [name, value] of Object.entries(headers ?? {})) res.setHeader(name, value);
      };
      res.end = (body) => {
        res.body = body ?? "";
        res.writableEnded = true;
        res.emit("finish");
      };
      return res;
    };
    const request = (target: string, headers: Record<string, string> = {}, method = "GET") => Object.assign(new EventEmitter(), { url: target, method, complete: true, headers: { host: "127.0.0.1:3777", ...headers }, socket: { remoteAddress: "127.0.0.1" }, destroy: () => undefined, resume: () => undefined });
    const waitingAnswers: (() => void)[] = [];
    const wired = doorWatch.createDoorWatch({ file: null, now: () => clock, delay: (_ms, run) => waitingAnswers.push(run) });
    let limited = 0;
    let handled = 0;
    let sawInternalHeader = false;
    let answering = true;
    // Read through a function: the counters are changed inside the handler, where the type checker does not look.
    const tally = (): { limited: number; handled: number; sawInternalHeader: boolean } => ({ limited, handled, sawInternalHeader });
    const handler = front.createHandler({
      handle: (req, res) => {
        handled += 1;
        if ("x-athena-internal" in (req as { headers: Record<string, string> }).headers) sawInternalHeader = true;
        (res as FakeResponse).writeHead(404);
        (res as FakeResponse).end("");
      },
      limiter: { check: () => ((limited += 1), { ok: true }) },
      door: wired,
      front: "guard; test",
      answers: () => answering,
      internalOf: (req) => (req as { headers: Record<string, string> }).headers["x-athena-internal"] === "the-token",
    });
    const decoyReq = request("/wp-login.php", { "user-agent": "x" }, "POST");
    const decoyRes = response();
    handler(decoyReq, decoyRes);
    decoyReq.emit("data", Buffer.from(`log=admin&pwd=${wired.token().slice(0, 12)}`));
    must(!decoyRes.writableEnded && tally().limited === 0 && tally().handled === 0 && waitingAnswers.length === 1, "诱饵请求：先拖着，不过限速，也不到应用");
    waitingAnswers.splice(0).forEach((run) => run());
    must(decoyRes.statusCode === 200 && !("x-athena-front" in decoyRes.headers) && decoyRes.headers["x-content-type-options"] === "nosniff" && decoyRes.headers["cache-control"] === "no-store" && !/athena/i.test(decoyRes.body) && wired.snapshot().signs.honeytoken?.count === 1, "假页面不带 Athena 的标头，带 nosniff；发给假登录框的假口令被认出来");
    const refusedRes = response();
    handler(request("/api/status", { "user-agent": "artex-enrich/1.0" }), refusedRes);
    must(refusedRes.statusCode === 403 && tally().limited === 0 && tally().handled === 0, "攻击框架默认的用户代理：403，不过限速");
    const passedRes = response();
    handler(request("/zz-nothing", { "user-agent": "x" }), passedRes);
    must(tally().limited === 1 && tally().handled === 1 && passedRes.headers["x-athena-front"] === "guard; test", "别的请求：过限速，到应用，带着前置的标头");
    const internalBefore = wired.snapshot().days[0].n;
    handler(request("/.env", { "x-athena-internal": "the-token" }), response());
    must(tally().limited === 1 && tally().handled === 2 && !tally().sawInternalHeader && wired.snapshot().days[0].n === internalBefore, "服务自己的值守请求：门口不计数，不过限速，内部标头不传给应用");
    answering = false;
    const offRes = response();
    handler(request("/.env", { "user-agent": "artex-enrich/1.0" }), offRes);
    must(tally().handled === 3 && tally().limited === 2 && offRes.headers["x-athena-front"] === "guard; test" && wired.snapshot().signs.decoy.answered === false, "开关关着（每个请求现问）：诱饵地址和那个用户代理都放行，迹象照记，记下是「没回应」");
    const crossRes = response();
    handler(request("/api/login", { origin: "http://other.example", "user-agent": "x" }, "POST"), crossRes);
    must(crossRes.statusCode === 403 && tally().handled === 3, "别的站点打接口：在门口之前就拒绝了");

    // ── 8. 对话里只认剧本的名字 ──
    const intent = (text: string) => parseIntent(text) as { kind: string; ask?: string; on?: boolean };
    must(intent("防护剧本").ask === "how" && intent("盘点攻击路径").ask === "paths" && intent("上次的剧本").ask === "last" && intent("看看最近的防护剧本的结果").ask === "last", "对话里叫得出剧本");
    must(intent("攻击路径").ask === "how" && intent("看看攻击路径").ask === "paths" && intent("请帮我盘点攻击路径。").kind === "playbook", "盘点攻击路径会读本机，所以要带动词；只说这四个字只给说明");
    for (const text of ["攻击路径是什么", "这条攻击路径怎么防", "帮我规划一下攻击路径", "剧本杀好玩吗", "我在写一个剧本"]) must(intent(text).kind === "talk", `不是在叫剧本：${text}`);
    must(intent("按下杀开关，再看防护剧本").kind === "kill" && intent("按下杀开关，再看防护剧本").on === true, "提到杀开关的话先按杀开关");
    must(intent(REPORT_EN).kind === "refuse" || intent(REPORT_EN).kind === "talk" || intent(REPORT_EN).kind === "duel" || intent(REPORT_EN).kind === "adversary", "整篇报告贴进对话不会跑剧本：报告走页面和终端");

    // ── 9. 调查值守的发现：只读 Athena 自己的账本 ──
    const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000);
    const ledgerRows = [
      { id: "selfcheckrow0001", at: hoursAgo(200), moduleSlug: "passkey-factory", detail: `logon failed=12 block=skipped sig=${findingSig("logon:volume")}` },
      { id: "selfcheckrow0002", at: hoursAgo(20), moduleSlug: "antibody-plane", detail: `door sign=decoy failed=0 block=skipped sig=${findingSig("door:decoy:1")}` },
      { id: "selfcheckrow0003", at: hoursAgo(5), moduleSlug: "phish-antibody", detail: `door sign=honeytoken told-only kill-switch sig=${findingSig("door:honeytoken:1")}` },
      { id: "selfcheckrow0004", at: hoursAgo(4), moduleSlug: "vendor-breaker", detail: `task failed=0 block=skipped sig=${findingSig("task:x")}` },
      { id: "selfcheckrow0005", at: hoursAgo(1), moduleSlug: "x", detail: "<script>alert(1)</script> 外来的字 sig=0000000000000000" },
    ];
    must(parseFindingRow({ id: "selfcheckrow0006", at: hoursAgo(2), moduleSlug: "antibody-plane", detail: "door sign=<b>x</b> failed=0 block=skipped sig=0000000000000000" })?.kind === "door", "门口的行里不认识的迹象名不读成四种里的任何一种");
    const parsedRows = ledgerRows.map(parseFindingRow);
    must(parsedRows[0]?.kind === "logon" && parsedRows[0]?.failed === 12 && parsedRows[0]?.cut === true && parsedRows[1]?.kind === "door-decoy" && parsedRows[2]?.kind === "door-honeytoken" && parsedRows[2]?.cut === false && parsedRows[3]?.kind === "task" && parsedRows[4] === null, "账本的行读得出类别、次数、落没落刀；不是值守写的那种行不读");
    const found = parsedRows.filter((row): row is FindingRow => row !== null);
    const combined = investigate({ findings: found, now });
    must(combined.focus?.id === "selfcheckrow0004" && combined.assessment === "combined" && combined.around.length === 3 && combined.total === 4 && combined.techniques.some((entry) => entry.id === "T1053.005" && entry.name.length > 0) && combined.checks.length >= 1, "最近一件放回前后一天里看：几类不同的事凑在一起");
    must(investigate({ findings: found.slice(0, 1), now }).assessment === "single" && /判断不了/.test(investigate({ findings: found.slice(0, 1), now }).summary), "单独一件；是不是入侵，照实说判断不了");
    const thrice = [40, 80, 120].map((hours, index) => ({ ...found[0], id: `selfcheckrep000${index}`, at: now - hours * 3_600_000 }));
    must(investigate({ findings: thrice, now }).assessment === "repeated", "同一类十四天里三次：反复出现");
    const older = investigate({ findings: found, focusId: "selfcheckrow0001", now });
    must(older.focus?.kind === "logon" && older.around.length === 1 && older.assessment === "single" && investigate({ findings: found, focusId: "no-such-row", now }).focus?.id === "selfcheckrow0004", "可以指定账本里的一行；指定的那行不在，就看最近的一件");
    const sameReading: FindingRow[] = [{ ...found[1], id: "selfchecksame001", at: now - 60_000 }, { ...found[2], id: "selfchecksame002", at: now - 50_000 }, { ...found[1], id: "selfchecksame003", at: now - 40_000 }];
    must(investigate({ findings: sameReading, now }).focus?.id === "selfchecksame002", "一次读数里有好几件发现：看分量最重的那一件（假凭据被用了），不是碰巧最后写下的那一件");
    const nothing = investigate({ findings: [], now });
    must(nothing.focus === null && nothing.assessment === "none" && /没有报过/.test(nothing.summary) && /不等于安全/.test(reportInvestigation(nothing)), "没有发现时照实说，不当成安全");
    const told = reportInvestigation(combined);
    must(/先核对什么/.test(told) && /就是这一件/.test(told) && /只说了一次/.test(told) && /不等于「是入侵」/.test(told) && !/script|外来的字/.test(told), "报告里有时间线、核对的顺序和边界；账本里不合格式的行一个字也进不来");
    const looked = await runPlaybook({ prisma, name: "investigate-findings", sources: { findings: async () => found, now }, stateDir: tmp });
    must(looked.status === "completed" && looked.verdict === null && looked.steps.length === 1 && looked.steps[0].station === "investigation" && !looked.proposalMade && (looked.glance.investigation ?? []).some((line) => /凑在一起/.test(line)) && (await prisma.systemState.findUnique({ where: { id: 1 } }))?.catalogSize === 15, "作为剧本跑：一站，没有结论词，不留提案，动作清单不变");
    must(intent("调查发现").ask === "investigate" && intent("调查一下刚才的那件发现").ask === "investigate" && intent("请帮我调查值守的发现。").ask === "investigate" && intent("调查一下隔壁公司的服务器").kind !== "playbook" && intent("调查发现了什么问题").kind !== "playbook", "对话里叫得出「调查发现」；整句话只能是它");

    // ── 10. 内存快用完的时候要说 ──
    const GB = 1024 ** 3;
    must(memoryNote({ heapUsed: 0.5 * GB, limit: 4 * GB, dev: true }) === null && memoryNote({ heapUsed: 2.3 * GB, limit: 4 * GB, dev: true }) === null, "内存还宽裕的时候不说");
    const devNote = memoryNote({ heapUsed: 2.5 * GB, limit: 4 * GB, dev: true }) ?? "";
    must(/开发模式/.test(devNote) && /npm run serve/.test(devNote) && /63%/.test(devNote) && /值守也就跟着停/.test(devNote), "开发模式下内存用到六成：说明原因、后果和怎么办");
    const prodNote = memoryNote({ heapUsed: 3.99 * GB, limit: 4 * GB, dev: false }) ?? "";
    must(/重启/.test(prodNote) && !/开发模式/.test(prodNote) && /99%/.test(prodNote) && memoryNote({ heapUsed: 1, limit: 0, dev: true }) === null && memoryNote({ heapUsed: Number.NaN, limit: 4 * GB, dev: true }) === null, "正式运行时也说，话不一样；读不出上限就不说");
    const packageJson = JSON.parse(await readFile(path.join(__dirname, "..", "package.json"), "utf8")) as { scripts: Record<string, string> };
    must(/next build/.test(packageJson.scripts.serve ?? "") && /serve\.cjs start/.test(packageJson.scripts.serve ?? "") && /npm run serve/.test(await readFile(path.join(__dirname, "serve.cjs"), "utf8")), "平时使用的启动命令是先构建、再以正式模式启动；开发模式启动时会提醒");
  } finally {
    await prisma?.$disconnect().catch(() => undefined);
    await rm(tmp, { recursive: true, force: true });
  }
}
