/**
 * Self-check for the playbooks: the four stations, the session record, the door watch.
 *
 * No network, no model, and nothing depends on the machine it runs on: the reports are two short
 * texts written for this check, host readings are passed in, and the ledger is a temporary copy.
 */
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { artexActuatorFor } from "../src/lib/os/adversary-artex";
import type { BasicsItem, BasicsReport } from "../src/lib/os/basics";
import type { Exposure, ExposureReading } from "../src/lib/os/basics/exposure";
import { queueNotice, speakNotice, findingSig } from "../src/lib/os/basics/notices";
import { CLOSED_ACTUATORS, reviewCall } from "../src/lib/os/constitution";
import { parseIntent } from "../src/lib/os/dot-mind";
import { PLAYBOOKS, runPlaybook, speakGlance } from "../src/lib/os/playbook";
import { TECHNIQUES, techniqueById } from "../src/lib/os/playbook/attack";
import { BUILT_IN, authorDetections, manyAccountsAtOnce, parseAccessLog, parseAuthEvents, sprayThenSuccess, type AuthEvent, type History, type Telemetry } from "../src/lib/os/playbook/detect";
import { decideDoor, readDoorSigns } from "../src/lib/os/playbook/door";
import { prioritise, scoreOf, verdictOf, type Risk } from "../src/lib/os/playbook/posture";
import { assessExposure, risingNames, serverShellsIn, type HostFacts } from "../src/lib/os/playbook/recon";
import { REPORT_MAX_CHARS, extractThreatIntel, refang, reportThreatIntel } from "../src/lib/os/playbook/threat-intel";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const doorWatch = require("./door-watch.cjs") as {
  DECOYS: Map<string, string>;
  decoyKind: (path: string) => string | null;
  agentFamily: (agent: string) => string;
  fakeBody: (kind: string, token: string) => { type: string; body: string };
  createDoorWatch: (options: { file: string | null; now: () => number; delay?: (ms: number, run: () => void) => void }) => {
    arrive: (request: Record<string, unknown>) => { action: string; kind?: string; delayMs?: number; body?: string; type?: string };
    leave: (status: number) => void;
    tarpit: (decision: unknown, send: (page: { status: number; type: string; body: string }) => void) => void;
    snapshot: () => { token: string; minutes: Record<string, number>[]; signs: Record<string, { count: number; last: number }> };
    save: () => void;
    token: () => string;
    waiting: () => number;
  };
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
    must(!/https?:\/\//.test(written) && /hxxps:\/\/files\.example\[\.\]com/.test(written) && /威胁情报/.test(written), "写出来的报告里，网址是点不开的样子");
    const zh = extractThreatIntel(REPORT_ZH).techniques;
    for (const id of ["T1110.003", "T1505.003", "T1003.008", "T1552.001", "T1190", "T1595.001", "T1595.003", "T1594", "T1213.006", "T1552.004", "T1588.002"]) {
      must(zh.find((entry) => entry.id === id)?.how === "described", `没有写编号的中文报告，从描述里读出 ${id}`);
    }
    must(extractThreatIntel("x".repeat(REPORT_MAX_CHARS + 10)).truncated && !extractThreatIntel("short").truncated, "超长的报告只读前面，并且说出来");
    const long = [`${"203.0.113.7 ".repeat(20000)}`, `${"a.".repeat(60000)}com`, `${"T1190 ".repeat(30000)}`, `${"hxxp://".repeat(30000)}`, `${"artex-enrich/".repeat(20000)}*`, `${"密码喷洒".repeat(40000)}`];
    must(fastEnough(() => long.forEach((text) => extractThreatIntel(text)), 4000), "很长的一段文字也要很快读完");
    const hostile = extractThreatIntel('Storm-1234 used T1190. <script>alert(1)</script> | `rm -rf` | hxxp://evil[.]com/a?b=<img src=x>');
    must(!/<script|<img|`rm/.test(reportThreatIntel(hostile)), "报告里的尖括号和反引号不原样写出去");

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
    const auth = parseAuthEvents(["Dec  1 02:59:01 host sshd[1]: Failed password for invalid user admin from 203.0.113.9 port 22 ssh2", "2026-12-01T02:59:30.123456+00:00 host sshd[2]: Accepted publickey for zhao from 198.51.100.4 port 51000 ssh2", "Dec  1 02:59:40 host sudo: pam_unix(sudo:session): session opened"], now);
    must(auth.length === 2 && auth[0].ok === false && auth[0].user === "admin" && auth[0].source === "203.0.113.9" && auth[1].ok === true && Math.abs(auth[1].at - Date.parse("2026-12-01T02:59:30Z")) < 2000, "登录日志的两种时间写法都读得懂，别的行不读");
    const web = parseAccessLog(['203.0.113.7 - - [01/Dec/2026:02:00:00 +0000] "GET /wp-login.php?x=1 HTTP/1.1" 404 153 "-" "artex-enrich/1.0"', "not a log line"]);
    must(web.length === 1 && web[0].path === "/wp-login.php" && web[0].status === 404 && web[0].agent === "artex-enrich/1.0", "访问日志读得懂");

    // ── 5. 第四站：排序 ──
    must(scoreOf({ impact: 3, likelihood: 3, usedByThreat: true, reachable: true, onHighPath: true }) === 13 && scoreOf({ impact: 2, likelihood: 2, usedByThreat: false, reachable: false, onHighPath: false }) === 4, "分数是影响乘可能，报告用得到加三，在高影响路径上加一");
    const risk = (score: number, used = true): Risk => ({ rank: 1, title: "x", score, factors: { impact: 3, likelihood: 3, usedByThreat: used, reachable: false, onHighPath: false }, affected: "", why: "", fix: "", techniques: [] });
    must(verdictOf([risk(12), risk(9), risk(9)], true) === "significantly-exposed" && verdictOf([risk(12), risk(9)], true) === "exposed" && verdictOf([risk(8), risk(13, false)], true) === "nothing-found" && verdictOf([], false) === "could-not-be-read", "结论的规则写在代码里，照着算得出来");
    const posture = prioritise({ intel, recon, detections: calm, basics, portsRead: true });
    must(posture.risks.length >= 4 && posture.risks.every((entry, index) => index === 0 || posture.risks[index - 1].score >= entry.score) && posture.risks[0].factors.usedByThreat, "风险按分数从高到低排，报告用得到的在前");
    must(posture.verdict === "significantly-exposed" && /显著暴露/.test(posture.summary), "三项报告用得到的风险都在九分以上：显著暴露");
    const blind = prioritise({ intel, recon: unread, detections: calm, basics: basicsOf([item("exposure", "unknown"), item("patch", "unknown")]), portsRead: false });
    must(blind.unread.length >= 3 && blind.verdict !== "nothing-found" && /不能当成/.test(blind.summary), "读不到的单独列出，不当成低风险，也不下「没有发现」的结论");

    // ── 6. 剧本和会话 ──
    const sources = { exposure: async () => exposureOf(open), host: async () => HOST, basics: async () => basics, history: async () => ({ history: quiet, available: logs }), wsl: false };
    const dry = await runPlaybook({ prisma: live, name: "protect-against-a-threat", text: REPORT_EN, sources, persist: false });
    must(dry.id === null && dry.status === "completed" && dry.steps.length === 4 && dry.steps.every((step) => step.status === "completed") && dry.verdict === "significantly-exposed", "四站依次做完；不写账本的时候什么都不写");
    must(Object.keys(dry.glance).length === 4 && /没有改动这台电脑/.test(speakGlance(dry)) && /显著暴露/.test(speakGlance(dry)), "一眼看完：每站一栏，并说明没有动任何东西");
    const notReport = await runPlaybook({ prisma: live, name: "protect-against-a-threat", text: "今天天气不错，我去公园走了走，回来之后喝了一杯茶，然后看了一会儿书，没有什么特别的事情发生，晚饭吃了面条。明天打算去买菜，顺便把自行车修一修，周末和朋友约了去爬山，希望不要下雨。", sources, persist: false });
    must(notReport.status === "ended_with_failures" && notReport.steps.length === 1 && notReport.verdict === null, "不是威胁报告的文字：第一站就说读不出来，后面不做");
    let refused = false;
    await runPlaybook({ prisma: live, name: "protect-against-a-threat", text: "太短", sources, persist: false }).catch(() => (refused = true));
    must(refused, "要报告的剧本没给报告：不跑");
    const paths = await runPlaybook({ prisma: live, name: "identify-attack-paths", sources, persist: false });
    must(paths.status === "completed" && paths.steps.length === 1 && paths.steps[0].station === "recon" && /够得到/.test(paths.steps[0].report), "不用报告的剧本：盘点攻击路径");
    must(PLAYBOOKS.length === 5 && PLAYBOOKS.every((entry) => entry.stations.length >= 1), "五个剧本");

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
    must(doorWatch.decoyKind("/.env") === "env" && doorWatch.decoyKind("/WP-Login.php") === "login" && doorWatch.decoyKind("/admin/") === "admin" && doorWatch.decoyKind("/basics") === null && doorWatch.decoyKind("/api/bot") === null && doorWatch.decoyKind("/") === null, "诱饵地址按整条路径认，Athena 自己的地址不是诱饵");
    const real = new Set<string>(["/"]);
    const walk = async (dir: string, prefix: string) => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const group = /^\(.*\)$/.test(entry.name);
        const next = group ? prefix : `${prefix}/${entry.name}`;
        if (!group) real.add(next.toLowerCase());
        await walk(path.join(dir, entry.name), next);
      }
    };
    await walk(path.join(__dirname, "..", "src", "app"), "");
    must([...doorWatch.DECOYS.keys()].every((decoy) => !real.has(decoy)), "没有一个诱饵地址和 Athena 真的页面或接口重名");
    must(doorWatch.agentFamily("artex-enrich/1.0") === "framework" && doorWatch.agentFamily("norma/0.4") === "fetch" && doorWatch.agentFamily("curl/8.5.0") === "automation" && doorWatch.agentFamily("Mozilla/5.0 (X11)") === "browser" && doorWatch.agentFamily("") === "none" && doorWatch.agentFamily("my-artex-enrich/1.0") === "other", "用户代理按开头认，普通工具的默认值只算数量");
    let clock = now;
    const queued: (() => void)[] = [];
    const door = doorWatch.createDoorWatch({ file: null, now: () => clock, delay: (_ms, run) => queued.push(run) });
    const first = door.arrive({ pathname: "/.env", userAgent: "curl/8.5.0" });
    must(first.action === "decoy" && first.kind === "env" && (first.delayMs ?? 0) >= 2000 && (first.delayMs ?? 0) <= 6000 && (first.body ?? "").includes(door.token()) && /^[0-9a-f]{24}$/.test(door.token()), "诱饵地址：慢慢回一张带着本机专属假凭据的假页面");
    must(!/athena/i.test(JSON.stringify(doorWatch.fakeBody("env", "0".repeat(24)))) && !/athena/i.test(doorWatch.fakeBody("login", "x").body + doorWatch.fakeBody("api", "x").body + doorWatch.fakeBody("status", "x").body), "假页面不说这是谁的门");
    for (let index = 0; index < 7; index += 1) door.arrive({ pathname: "/admin", userAgent: "x" });
    must(door.waiting() === 8 && door.arrive({ pathname: "/login", userAgent: "x" }).action === "decoy-busy", "同时拖着的假页面最多八个，再多的直接回没有");
    let sent = 0;
    door.tarpit(first, () => (sent += 1));
    queued.forEach((run) => run());
    must(sent === 1 && door.waiting() === 7, "拖够了时间才回，回完让出位置");
    must(door.arrive({ pathname: "/", userAgent: "artex-enrich/1.0" }).action === "refuse" && door.arrive({ pathname: "/", userAgent: "artex-enrich/1.0", answer: false }).action === "pass" && door.arrive({ pathname: "/.env", userAgent: "x", answer: false }).action === "pass", "攻击框架默认的用户代理被拒绝；关掉诱饵以后只记不拦");
    must(door.arrive({ pathname: "/api/status", url: `/api/status?key=act_${door.token()}`, userAgent: "x" }).action === "pass" && door.snapshot().signs.honeytoken?.count === 1, "假凭据被带回来：记下");
    must(!door.snapshot().signs.burst, "还没有突发");
    clock += 60_000;
    for (let index = 0; index < 120; index += 1) {
      door.arrive({ pathname: `/probe-${index}`, userAgent: "x" });
      door.leave(404);
    }
    const snap = door.snapshot();
    must(snap.signs.burst?.count === 1 && snap.signs.decoy.count >= 9 && snap.signs["framework-agent"].count === 2, "一分钟里上百个不同地址和成堆的错误：记一次突发");
    must(!/probe-|\.env|artex|curl/i.test(JSON.stringify({ ...snap, token: "" })) && snap.minutes.length === 2 && snap.minutes[1].p === 120 && snap.minutes[1].e === 120, "记录里只有数量和时间：对方发来的路径和用户代理一个字都不留");
    const doorFile = path.join(tmp, "door-watch.json");
    await writeFile(doorFile, JSON.stringify({ version: 1, token: "0".repeat(24), minutes: [], signs: { decoy: { count: 3, last: now - 60_000 }, honeytoken: { count: 1, last: now - 30_000 }, burst: { count: 1, last: now - 3 * 3_600_000 }, "framework-agent": { count: 1, last: now + 3_600_000 }, other: { count: 9, last: now } } }));
    const signs = await readDoorSigns(tmp, now);
    must(signs.map((entry) => entry.sign).join() === "honeytoken,decoy", "只把刚发生的算作新的事：几小时前的和时间在未来的不算，不认识的种类不算");
    const decisions = decideDoor(signs);
    must(decisions.length === 2 && decisions[0].signature === "door:honeytoken" && decisions[0].slug === "id-incinerator" && decisions[1].slug === "antibody-plane" && decisions.every((entry) => entry.blockIp === null && /没有改动任何东西/.test(entry.fact)), "门口的发现落到已有的模块上");
    for (const decision of decisions) {
      const actuator = artexActuatorFor({ policy: decision.policy, slug: decision.slug });
      must((CLOSED_ACTUATORS as readonly string[]).includes(actuator) && reviewCall(actuator).allow, `门口的发现用的是十五个动作里的：${actuator}`);
    }
    must((await readDoorSigns(path.join(tmp, "nowhere"), now)).length === 0, "没有记录就是没有发现");
    const noticeFile = path.join(tmp, "unseen-notices.json");
    const notice = await queueNotice(noticeFile, { kind: "door", cut: true, subject: "decoy", sig: findingSig("door:decoy") });
    must(notice && /诱饵地址/.test(speakNotice(notice, { sigs: [findingSig("door:decoy")] })) && /可疑的请求/.test(speakNotice(notice, {})) && !/诱饵地址/.test(speakNotice(notice, {})), "门口的事也先记后说；账本不认得的，只说固定的一句");
    const forged = await queueNotice(noticeFile, { kind: "door", cut: true, subject: "/.env?<script>", sig: findingSig("door:x") });
    must(forged && forged.subject === undefined, "门口这一类的主体只能是四个固定的词");

    // ── 8. 对话里只认剧本的名字 ──
    const intent = (text: string) => parseIntent(text) as { kind: string; ask?: string; on?: boolean };
    must(intent("防护剧本").ask === "how" && intent("盘点攻击路径").ask === "paths" && intent("上次的剧本").ask === "last" && intent("看看最近的防护剧本的结果").ask === "last", "对话里叫得出剧本");
    for (const text of ["攻击路径是什么", "这条攻击路径怎么防", "帮我规划一下攻击路径", "剧本杀好玩吗", "我在写一个剧本"]) must(intent(text).kind === "talk", `不是在叫剧本：${text}`);
    must(intent("按下杀开关，再看防护剧本").kind === "kill" && intent("按下杀开关，再看防护剧本").on === true, "提到杀开关的话先按杀开关");
    must(intent(REPORT_EN).kind === "refuse" || intent(REPORT_EN).kind === "talk" || intent(REPORT_EN).kind === "duel" || intent(REPORT_EN).kind === "adversary", "整篇报告贴进对话不会跑剧本：报告走页面和终端");
  } finally {
    await prisma?.$disconnect().catch(() => undefined);
    await rm(tmp, { recursive: true, force: true });
  }
}
