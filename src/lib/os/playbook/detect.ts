import { createHash } from "crypto";
import { createReadStream } from "fs";
import { readFile, stat } from "fs/promises";
import { createInterface } from "readline";
import path from "path";
import type { PrismaClient } from "@prisma/client";
import type { ThreatIntel } from "./threat-intel";

/**
 * Station three: can I detect it?
 *
 * It sets the report's techniques against what Athena already watches, and for what is not covered
 * it drafts detections: what to look for, in which log, how often, what else would trip it. Each
 * draft that this machine has a log for is replayed over the log as far back as fourteen days, so
 * the owner sees how often it would have fired here before deciding anything.
 *
 * A draft is only ever a draft. Nothing is switched on: the drafts go to the owner as one pending
 * proposal, and a rule that would fire on ordinary tools alone is turned down here and said so.
 */

export type Telemetry = "athena-door" | "auth-log" | "web-access-log" | "process-events" | "file-events" | "network-flow" | "cloud-audit";
export type BuiltIn = { id: string; title: string; techniques: string[] };
export type Replay = { days: number; windows: number; alerts: number; equivalent14: number; peak: number; median: number; entities: number };
export type Rating = "ready" | "tuning" | "review" | "gap";
export type Proposal = {
  id: string;
  title: string;
  description: string;
  severity: "high" | "medium" | "low";
  techniques: string[];
  telemetry: Telemetry;
  lookbackMin: number;
  logic: string;
  sigma: string;
  benign: string[];
  tuning: string[];
  limits: string[];
  existing: string[];
  replay: Replay | null;
  rating: Rating;
  why: string;
};
export type CoverageRow = { technique: string; name: string; builtIn: string[]; proposed: string[]; state: "covered" | "proposed" | "gap" | "not-here" };
export type Detections = {
  coverage: CoverageRow[];
  proposals: Proposal[];
  turnedDown: { title: string; why: string }[];
  builtIn: BuiltIn[];
  /** How many findings Athena's own watch made in the last fourteen days: the yardstick for "noisy". */
  baseline14: number;
  threshold: number;
  /** What Athena's own door recorded in the last fourteen days. Null when there is no record yet. */
  door: { minutes: number; requests: number; decoys: number; framework: number; bursts: number } | null;
  summary: string;
};

export type DoorMinute = { m: number; n: number; p: number; e: number; d: number; ax: number; nm: number; au: number };
export type AuthEvent = { at: number; ok: boolean; user: string; source: string };
export type WebHit = { at: number; ip: string; path: string; status: number; agent: string };
export type History = {
  now: number;
  /** Findings of Athena's own watch, per day, oldest first, fourteen entries. */
  ledgerDaily: number[];
  door: DoorMinute[] | null;
  auth: AuthEvent[] | null;
  /** How many days of the sign-in log were read, whether or not any sign-in is in them. */
  authDays: number;
  web: WebHit[] | null;
  webDays: number;
  /** Whether this machine keeps a log of started processes and of written files (auditd, Sysmon). */
  processEvents: boolean;
};

/** What Athena watches without being asked, and which techniques each of those answers. */
export const BUILT_IN: BuiltIn[] = [
  { id: "watch-failed-logons", title: "值守：一分钟内登录失败堆高", techniques: ["T1110", "T1110.001", "T1110.003", "T1110.004"] },
  { id: "watch-new-credentials", title: "值守：本机账户凭据或 SSH 授权公钥被改", techniques: ["T1098", "T1098.004", "T1136.001"] },
  { id: "watch-new-task", title: "值守：新的计划任务", techniques: ["T1053.003", "T1053.005"] },
  { id: "watch-new-start", title: "值守：新的开机启动项", techniques: ["T1547.001"] },
  { id: "canary-files", title: "值守：诱饵文件被改写、删除或改名", techniques: ["T1486", "T1490"] },
  { id: "door-agent", title: "Athena 自己的门：自动化攻击框架默认的用户代理", techniques: ["T1595.002", "T1594"] },
  { id: "door-decoy", title: "Athena 自己的门：有人请求了诱饵路径", techniques: ["T1595.002", "T1595.003", "T1190"] },
  { id: "door-burst", title: "Athena 自己的门：一分钟里上百个不同路径和成堆的错误", techniques: ["T1595", "T1595.001", "T1595.003", "T1046"] },
  { id: "door-honeytoken", title: "Athena 自己的门：诱饵凭据被拿来用了", techniques: ["T1552.001", "T1078"] },
];

const DAY = 86_400_000;

/** A stable id in UUID form for a rule, so the same draft keeps the same id from run to run. */
function ruleId(name: string): string {
  const hex = createHash("sha1").update(`athena-playbook:${name}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function sigma(input: { name: string; title: string; description: string; level: string; techniques: string[]; logsource: string[]; detection: string[]; falsepositives: string[]; correlation?: string[] }): string {
  const today = new Date().toISOString().slice(0, 10);
  return [
    `title: ${input.title}`,
    `id: ${ruleId(input.name)}`,
    "status: experimental",
    `description: ${input.description}`,
    "author: Athena (drafted by the playbook, to be reviewed before use)",
    `date: ${today}`,
    "tags:",
    ...input.techniques.map((id) => `  - attack.${id.toLowerCase()}`),
    "logsource:",
    ...input.logsource.map((line) => `  ${line}`),
    "detection:",
    ...input.detection.map((line) => `  ${line}`),
    "falsepositives:",
    ...input.falsepositives.map((line) => `  - ${line}`),
    `level: ${input.level}`,
    ...(input.correlation ? ["---", ...input.correlation] : []),
  ].join("\n");
}

type Draft = Omit<Proposal, "replay" | "rating" | "why"> & { replayWith?: (history: History) => { alerts: number[]; entities: number; days: number } | null };

/** Alerts per window → the figures a replay reports. `alerts` holds one number per window that had any. */
function replayOf(result: { alerts: number[]; entities: number; days: number }, lookbackMin: number): Replay {
  const windows = Math.max(1, Math.round((result.days * 1440) / lookbackMin));
  const total = result.alerts.reduce((sum, value) => sum + value, 0);
  const sorted = [...result.alerts].sort((a, b) => a - b);
  // Windows with nothing in them count: over a quiet fortnight the median is zero.
  const median = result.alerts.length * 2 > windows ? sorted[Math.floor(sorted.length / 2)] : 0;
  return { days: Math.round(result.days * 10) / 10, windows, alerts: total, equivalent14: Math.round((total * 14) / Math.max(result.days, 1 / 24)), peak: sorted[sorted.length - 1] ?? 0, median, entities: result.entities };
}

function spanDays(first: number | undefined, now: number): number {
  return first == null ? 0 : Math.min(14, Math.max(0, (now - first) / DAY));
}

/** A burst at the door, by the threshold public reporting gives: a hundred paths and fifty client errors within a minute. */
export const isBurst = (minute: DoorMinute) => minute.p >= 100 && minute.e >= 50;

/** Sign-in failures from one source against several accounts inside ten minutes, then a success from that source within half an hour. */
export function sprayThenSuccess(events: AuthEvent[], now: number, users = 5): { alerts: number[]; entities: number; days: number } {
  const since = now - 14 * DAY;
  const recent = events.filter((event) => event.at >= since).sort((a, b) => a.at - b.at);
  const bySource = new Map<string, AuthEvent[]>();
  for (const event of recent) bySource.set(event.source, [...(bySource.get(event.source) ?? []), event]);
  const alerts: number[] = [];
  let entities = 0;
  for (const list of bySource.values()) {
    let hit = 0;
    for (let i = 0; i < list.length; i += 1) {
      if (!list[i].ok) continue;
      const before = list.filter((event) => !event.ok && event.at <= list[i].at && event.at >= list[i].at - 30 * 60_000);
      const burst = before.some((first) => new Set(before.filter((event) => event.at >= first.at && event.at < first.at + 10 * 60_000).map((event) => event.user)).size >= users);
      if (burst) hit += 1;
    }
    if (hit) {
      alerts.push(hit);
      entities += 1;
    }
  }
  return { alerts, entities, days: 0 };
}

/** Failures against many different accounts within one minute, whatever comes after. */
export function manyAccountsAtOnce(events: AuthEvent[], now: number, users = 10): { alerts: number[]; entities: number; days: number } {
  const since = now - 14 * DAY;
  const failed = events.filter((event) => !event.ok && event.at >= since);
  const byMinute = new Map<number, Set<string>>();
  for (const event of failed) {
    const minute = Math.floor(event.at / 60_000);
    if (!byMinute.has(minute)) byMinute.set(minute, new Set());
    byMinute.get(minute)?.add(event.user);
  }
  const alerts = [...byMinute.values()].filter((set) => set.size >= users).map(() => 1);
  return { alerts, entities: new Set(failed.map((event) => event.source)).size, days: 0 };
}

const DRAFTS: Draft[] = [
  {
    id: "web-server-starts-a-shell",
    title: "网页服务器进程启动了命令行",
    description: "A web server process starts a command shell.",
    severity: "high",
    techniques: ["T1505.003", "T1059", "T1059.004", "T1059.001"],
    telemetry: "process-events",
    lookbackMin: 60,
    logic: "父进程是网页服务器（nginx、apache2、httpd、php-fpm、w3wp、tomcat），子进程是 sh、bash、cmd.exe 或 PowerShell。",
    sigma: sigma({
      name: "web-server-starts-a-shell",
      title: "Web server process starts a command shell",
      description: "A shell whose parent is a web server process. Reported as a sign of a web shell in public reporting on automated intrusions.",
      level: "high",
      techniques: ["T1505.003", "T1059"],
      logsource: ["category: process_creation"],
      detection: [
        "selection_parent:",
        "  ParentImage|endswith:",
        "    - '/nginx'",
        "    - '/apache2'",
        "    - '/httpd'",
        "    - '/php-fpm'",
        "    - '\\w3wp.exe'",
        "    - '\\tomcat.exe'",
        "selection_child:",
        "  Image|endswith:",
        "    - '/sh'",
        "    - '/bash'",
        "    - '/dash'",
        "    - '\\cmd.exe'",
        "    - '\\powershell.exe'",
        "condition: selection_parent and selection_child",
      ],
      falsepositives: ["A site that runs system commands by design (image conversion, backup scripts started from the web application)"],
    }),
    benign: ["网站本来就会调系统命令（转图片、从网页里触发的备份脚本）"],
    tuning: ["把你的网站正常会启动的命令列成例外", "只看不属于发布流程的时间段"],
    limits: ["要有进程启动日志（Linux 上的 auditd，Windows 上的 Sysmon 或安全日志 4688）", "以 java 运行的应用服务器启动命令行很常见，这条没有包含 java"],
    existing: [],
  },
  {
    id: "script-written-into-a-web-root",
    title: "脚本文件被写进网站目录",
    description: "A script file is created or changed in a folder a web server serves.",
    severity: "high",
    techniques: ["T1505.003", "T1105"],
    telemetry: "file-events",
    lookbackMin: 10,
    logic: "网站目录或上传目录里新建或改写了 .php、.jsp、.jspx、.asp、.aspx、.ashx 文件；十分钟里三个以上，或者写入的是数据库进程。",
    sigma: sigma({
      name: "script-written-into-a-web-root",
      title: "Script file written into a web root",
      description: "A server-side script appears in a web-reachable folder. Three or more within ten minutes, or any written by a database process, is the pattern reported for automated web shell attempts.",
      level: "high",
      techniques: ["T1505.003"],
      logsource: ["category: file_event"],
      detection: [
        "selection_folder:",
        "  TargetFilename|contains:",
        "    - '/var/www/'",
        "    - '/srv/www/'",
        "    - '/usr/share/nginx/html/'",
        "    - '\\inetpub\\wwwroot\\'",
        "selection_kind:",
        "  TargetFilename|endswith:",
        "    - '.php'",
        "    - '.jsp'",
        "    - '.jspx'",
        "    - '.asp'",
        "    - '.aspx'",
        "    - '.ashx'",
        "condition: selection_folder and selection_kind",
      ],
      falsepositives: ["Deploying the site", "A content management system updating itself"],
      correlation: ["title: Several scripts written into a web root within ten minutes", "correlation:", "  type: event_count", "  rules:", `    - ${ruleId("script-written-into-a-web-root")}`, "  group-by:", "    - Computer", "  timespan: 10m", "  condition:", "    gte: 3"],
    }),
    benign: ["你自己发布网站", "内容管理系统自动更新"],
    tuning: ["把发布用的账户和发布时间段列成例外"],
    limits: ["要有文件写入日志（auditd 的 watch，或 Sysmon 的文件创建事件）"],
    existing: [],
  },
  {
    id: "secret-files-read-in-a-burst",
    title: "短时间里读了好几种放密钥的文件",
    description: "Commands that touch three or more kinds of secret files within ten minutes.",
    severity: "high",
    techniques: ["T1552.001", "T1552.004", "T1003.008", "T1552", "T1005", "T1083"],
    telemetry: "process-events",
    lookbackMin: 10,
    logic: "同一台机器十分钟内的命令行里出现三种以上：/etc/shadow、.env、SSH 私钥、云凭据文件。",
    sigma: sigma({
      name: "secret-files-read-in-a-burst",
      title: "Command line touches a secret file",
      description: "A command line names a password file, a settings file with keys, a private key or a cloud credential file. One alone is ordinary; three kinds within ten minutes on one machine is the reported pattern.",
      level: "medium",
      techniques: ["T1552.001", "T1003.008"],
      logsource: ["category: process_creation"],
      detection: ["selection:", "  CommandLine|contains:", "    - '/etc/shadow'", "    - '.env'", "    - '.ssh/id_'", "    - '.aws/credentials'", "    - '.kube/config'", "condition: selection"],
      falsepositives: ["Backup jobs", "An administrator inspecting the machine", "Deployment scripts that read .env"],
      correlation: ["title: Three kinds of secret files touched within ten minutes", "correlation:", "  type: value_count", "  rules:", `    - ${ruleId("secret-files-read-in-a-burst")}`, "  group-by:", "    - Computer", "  timespan: 10m", "  condition:", "    field: CommandLine", "    gte: 3"],
    }),
    benign: ["备份任务", "你自己在排查问题", "读 .env 的发布脚本"],
    tuning: ["把备份和发布用的账户列成例外"],
    limits: ["要有进程启动日志", "程序直接打开文件而不经过命令行时看不到"],
    existing: ["door-honeytoken"],
  },
  {
    id: "password-spray-then-success",
    title: "对好几个账户试口令之后，同一来源登录成功",
    description: "Failed sign-ins against several accounts from one source, then a successful sign-in from that source.",
    severity: "high",
    techniques: ["T1110.003", "T1110.001", "T1110", "T1110.004", "T1078"],
    telemetry: "auth-log",
    lookbackMin: 30,
    logic: "同一个来源十分钟内对五个以上不同账户登录失败，半小时内这个来源又登录成功。",
    sigma: sigma({
      name: "password-spray-then-success",
      title: "Failed sign-ins against several accounts",
      description: "sshd rejects a password. The correlation below asks for five or more accounts from one source within ten minutes; a successful sign-in from the same source within thirty minutes makes it an incident.",
      level: "medium",
      techniques: ["T1110.003", "T1078"],
      logsource: ["product: linux", "service: sshd"],
      detection: ["selection:", "  message|contains:", "    - 'Failed password for'", "    - 'Invalid user'", "condition: selection"],
      falsepositives: ["A person who forgot which account they use here", "A monitoring probe with an outdated password"],
      correlation: ["title: Failed sign-ins against five or more accounts from one source within ten minutes", "correlation:", "  type: value_count", "  rules:", `    - ${ruleId("password-spray-then-success")}`, "  group-by:", "    - src_ip", "  timespan: 10m", "  condition:", "    field: user", "    gte: 5"],
    }),
    benign: ["自己记错了账户名", "带着旧口令的监控探针"],
    tuning: ["把自己常用的来源地址列成例外", "账户少的机器把五个降到三个"],
    limits: ["只看得到写进系统登录日志的登录（SSH、本机登录）", "对方每个账户只试一次、又很慢的时候抓不到"],
    existing: ["watch-failed-logons"],
    replayWith: (history) => (history.auth ? { ...sprayThenSuccess(history.auth, history.now), days: history.authDays } : null),
  },
  {
    id: "many-accounts-fail-within-a-minute",
    title: "一分钟里很多不同账户登录失败",
    description: "Sign-in failures for many different accounts within one minute.",
    severity: "medium",
    techniques: ["T1110.003", "T1110.004", "T1110"],
    telemetry: "auth-log",
    lookbackMin: 1,
    logic: "一分钟里十个以上不同账户登录失败。来源和用户代理会换，所以看的是节奏，不是来源。",
    sigma: sigma({
      name: "many-accounts-fail-within-a-minute",
      title: "Sign-in failure",
      description: "sshd rejects a password. The correlation asks for ten or more different accounts within one minute, whatever the source: sources rotate, the rhythm does not.",
      level: "low",
      techniques: ["T1110.003"],
      logsource: ["product: linux", "service: sshd"],
      detection: ["selection:", "  message|contains:", "    - 'Failed password for'", "    - 'Invalid user'", "condition: selection"],
      falsepositives: ["A shared machine after a password policy change"],
      correlation: ["title: Ten or more accounts fail to sign in within one minute", "correlation:", "  type: value_count", "  rules:", `    - ${ruleId("many-accounts-fail-within-a-minute")}`, "  timespan: 1m", "  condition:", "    field: user", "    gte: 10"],
    }),
    benign: ["多人共用的机器刚改过口令规则"],
    tuning: ["账户少的机器把十个降到五个"],
    limits: ["只看得到写进系统登录日志的登录"],
    existing: ["watch-failed-logons"],
    replayWith: (history) => (history.auth ? { ...manyAccountsAtOnce(history.auth, history.now), days: history.authDays } : null),
  },
  {
    id: "framework-agent-on-your-web-server",
    title: "自己的网站日志里出现攻击框架默认的用户代理",
    description: "A request to your own web server carries the default user agent of the reported framework.",
    severity: "medium",
    techniques: ["T1595.002", "T1594", "T1595"],
    telemetry: "web-access-log",
    lookbackMin: 60,
    logic: "访问日志里的用户代理以 artex-enrich/ 或 norma/ 开头。对方会换用户代理，所以这条只是旁证：有，值得看；没有，不说明没来过。",
    sigma: sigma({
      name: "framework-agent-on-your-web-server",
      title: "Default user agent of an automated intrusion framework",
      description: "The user agent starts with a default named in public reporting. Actors change it, so absence proves nothing.",
      level: "medium",
      techniques: ["T1595.002", "T1594"],
      logsource: ["category: webserver"],
      detection: ["selection:", "  cs-user-agent|startswith:", "    - 'artex-enrich/'", "    - 'norma/'", "condition: selection"],
      falsepositives: ["Your own authorised test with the same tool"],
    }),
    benign: ["你自己授权的测试用了同一个工具"],
    tuning: ["没有"],
    limits: ["对方改掉默认值就看不到", "要有网页服务器的访问日志"],
    existing: ["door-agent"],
    replayWith: (history) => {
      if (!history.web) return null;
      const since = history.now - 14 * DAY;
      const hits = history.web.filter((hit) => hit.at >= since && /^(?:artex-enrich|norma)\//i.test(hit.agent));
      const byHour = new Map<number, number>();
      for (const hit of hits) byHour.set(Math.floor(hit.at / 3_600_000), (byHour.get(Math.floor(hit.at / 3_600_000)) ?? 0) + 1);
      return { alerts: [...byHour.values()], entities: new Set(hits.map((hit) => hit.ip)).size, days: history.webDays };
    },
  },
  {
    id: "many-paths-and-errors-from-one-client",
    title: "一个来源一分钟里请求上百个不同路径，一半以上是错误",
    description: "One client asks for a hundred or more different paths within a minute and gets fifty or more client errors.",
    severity: "medium",
    techniques: ["T1595.003", "T1595.001", "T1595", "T1046"],
    telemetry: "web-access-log",
    lookbackMin: 1,
    logic: "同一个来源一分钟内请求 100 个以上不同路径，其中 50 个以上是 4xx。这是程序在枚举路径的样子。",
    sigma: sigma({
      name: "many-paths-and-errors-from-one-client",
      title: "Client error on a web server",
      description: "A request answered with a client error. The correlation asks for a hundred different paths from one client within a minute; fifty or more client errors among them is the published threshold.",
      level: "low",
      techniques: ["T1595.003"],
      logsource: ["category: webserver"],
      detection: ["selection:", "  sc-status|startswith: '4'", "condition: selection"],
      falsepositives: ["A crawler you allow", "A broken client retrying"],
      correlation: ["title: A hundred different paths from one client within a minute", "correlation:", "  type: value_count", "  rules:", `    - ${ruleId("many-paths-and-errors-from-one-client")}`, "  group-by:", "    - c-ip", "  timespan: 1m", "  condition:", "    field: cs-uri-stem", "    gte: 100"],
    }),
    benign: ["你允许的爬虫", "出了毛病、不停重试的客户端"],
    tuning: ["把自己的监控和爬虫列成例外", "小网站把 100 降到 40"],
    limits: ["对方放慢到每分钟几十个请求就看不到", "要有网页服务器的访问日志"],
    existing: ["door-burst"],
    replayWith: (history) => {
      if (!history.web) return null;
      const since = history.now - 14 * DAY;
      const recent = history.web.filter((hit) => hit.at >= since);
      const groups = new Map<string, { paths: Set<string>; errors: number }>();
      for (const hit of recent) {
        const key = `${hit.ip}|${Math.floor(hit.at / 60_000)}`;
        if (!groups.has(key)) groups.set(key, { paths: new Set(), errors: 0 });
        const group = groups.get(key);
        if (!group) continue;
        if (group.paths.size < 400) group.paths.add(hit.path);
        if (hit.status >= 400 && hit.status < 500) group.errors += 1;
      }
      const firing = [...groups.entries()].filter(([, group]) => group.paths.size >= 100 && group.errors >= 50);
      return { alerts: firing.map(() => 1), entities: new Set(firing.map(([key]) => key.split("|")[0])).size, days: history.webDays };
    },
  },
  {
    id: "server-calls-a-webhook-or-file-sharing-site",
    title: "服务器类的程序向 webhook 或文件共享网站发请求",
    description: "A server process makes outbound requests to webhook or file-sharing services.",
    severity: "medium",
    techniques: ["T1567", "T1102.002", "T1102", "T1041", "T1048", "T1071.001", "T1090"],
    telemetry: "network-flow",
    lookbackMin: 60,
    logic: "网页服务器、数据库这类平时不主动连外网的进程，连向了 webhook 或文件共享服务。",
    sigma: sigma({
      name: "server-calls-a-webhook-or-file-sharing-site",
      title: "Server process connects to a webhook or file-sharing service",
      description: "An outbound connection from a process that serves requests and does not normally start any. Fill in the services your own software really uses before turning this on.",
      level: "medium",
      techniques: ["T1567", "T1102.002"],
      logsource: ["category: network_connection"],
      detection: ["selection_process:", "  Image|endswith:", "    - '/nginx'", "    - '/apache2'", "    - '/httpd'", "    - '/php-fpm'", "    - '/mysqld'", "    - '/postgres'", "selection_direction:", "  Initiated: 'true'", "condition: selection_process and selection_direction"],
      falsepositives: ["A site that posts to a chat webhook by design", "Software checking for updates"],
    }),
    benign: ["网站本来就会往聊天工具的 webhook 发通知", "软件检查更新"],
    tuning: ["先把自己的软件真的会连的地方列出来"],
    limits: ["要有按进程记的出站连接日志；Athena 从配置里读不到出站连接"],
    existing: [],
  },
  {
    id: "credential-added-then-role-granted",
    title: "加了凭据之后一小时内又给了角色",
    description: "The same identity adds a credential to an application and is granted a role within an hour.",
    severity: "high",
    techniques: ["T1098.001", "T1098.003", "T1078.004", "T1528", "T1550.001", "T1087.004", "T1580", "T1651", "T1530", "T1552.005"],
    telemetry: "cloud-audit",
    lookbackMin: 60,
    logic: "云上的审计日志里，同一个身份先给应用加凭据，一小时内又被赋予角色。",
    sigma: sigma({
      name: "credential-added-then-role-granted",
      title: "Credential added to an application",
      description: "A credential is added to an application or service principal. A role assignment by the same identity within an hour is the reported pattern.",
      level: "medium",
      techniques: ["T1098.001", "T1098.003"],
      logsource: ["product: azure", "service: auditlogs"],
      detection: ["selection:", "  properties.message|contains:", "    - 'Add service principal credentials'", "    - 'Update application – Certificates and secrets management'", "condition: selection"],
      falsepositives: ["A planned key rotation followed by a planned permission change"],
    }),
    benign: ["计划内的换密钥加上计划内的权限调整"],
    tuning: ["把自动换密钥的流水线身份列成例外"],
    limits: ["这是云租户里的事。Athena 不读任何云租户，这条只是给你带去云上用的草稿"],
    existing: [],
  },
];

/** A rule that would fire on the default of ordinary tools is not drafted. */
const TURNED_DOWN = { title: "用户代理是 curl、Wget、python-requests、Go-http-client 或无界面浏览器就报", why: "这些是正常自动化工具的默认值，单凭它报，一天到晚都在响；报告自己也说这些在正当的自动化里很常见。" };

/**
 * `available` says which logs this machine has. A draft whose log is missing is kept, marked as a gap:
 * the owner may have that log somewhere Athena does not read.
 */
export function authorDetections(input: { intel: ThreatIntel; history: History; available: Record<Telemetry, boolean> }): Detections {
  const { intel, history } = input;
  const wanted = new Map(intel.techniques.map((item) => [item.id, item]));
  const baseline14 = history.ledgerDaily.reduce((sum, value) => sum + value, 0);
  // What "noisy" is measured against: what Athena's own watch has produced here in a fortnight, and never less than three.
  const threshold = Math.max(3, baseline14);
  const proposals: Proposal[] = [];
  for (const draft of DRAFTS) {
    const techniques = draft.techniques.filter((id) => wanted.has(id));
    if (!techniques.length) continue;
    const { replayWith, ...rest } = draft;
    const has = input.available[draft.telemetry];
    const ran = has && replayWith ? replayWith(history) : null;
    const replay = ran ? replayOf(ran, draft.lookbackMin) : null;
    let rating: Rating;
    let why: string;
    if (!has) {
      rating = "gap";
      why = "这台电脑上没有它要的那种日志（或者 Athena 读不到），所以没法在这里回放。";
    } else if (!replay) {
      rating = "review";
      why = "这类日志在，但 Athena 没有读它的办法，没有回放。";
    } else if (replay.days < 3) {
      rating = "review";
      why = `只有 ${replay.days} 天的日志，不够三天，不评。`;
    } else if (replay.equivalent14 > threshold) {
      rating = "tuning";
      why = `按十四天算会响 ${replay.equivalent14} 次，超过这台电脑自己的参照线（${threshold} 次）：先调。`;
    } else {
      rating = "ready";
      why = replay.alerts === 0 ? `回放了 ${replay.days} 天，一次没响。这只说明它在这里不吵，不说明它抓得到；启用之前仍要你看过。` : `回放了 ${replay.days} 天，响了 ${replay.alerts} 次，在参照线（${threshold} 次）以内。这是估计，不是自动启用。`;
    }
    proposals.push({ ...rest, techniques, replay, rating, why });
  }
  const coverage: CoverageRow[] = intel.techniques.map((item) => {
    const builtIn = BUILT_IN.filter((entry) => entry.techniques.includes(item.id)).map((entry) => entry.id);
    const proposed = proposals.filter((entry) => entry.techniques.includes(item.id)).map((entry) => entry.id);
    const state: CoverageRow["state"] = builtIn.length ? "covered" : proposed.length ? "proposed" : item.surface === "none" ? "not-here" : "gap";
    return { technique: item.id, name: item.name, builtIn, proposed, state };
  });
  const usesAgents = intel.indicators.some((item) => item.kind === "user-agent") || wanted.has("T1595.002");
  const covered = coverage.filter((row) => row.state === "covered" || row.state === "proposed").length;
  const summary = `报告里的 ${coverage.length} 项技术：Athena 已经在看的 ${coverage.filter((row) => row.state === "covered").length} 项，起草了检测的 ${coverage.filter((row) => row.state === "proposed").length} 项，没有办法的 ${coverage.filter((row) => row.state === "gap").length} 项，不在这台电脑上的 ${coverage.filter((row) => row.state === "not-here").length} 项。起草了 ${proposals.length} 条检测，覆盖 ${covered} 项技术：估计可以启用的 ${proposals.filter((p) => p.rating === "ready").length} 条，要先调的 ${proposals.filter((p) => p.rating === "tuning").length} 条，没评的 ${proposals.filter((p) => p.rating === "review").length} 条，缺日志的 ${proposals.filter((p) => p.rating === "gap").length} 条。没有一条被自动启用。`;
  const sinceMinute = Math.floor((history.now - 14 * DAY) / 60_000);
  const minutes = (history.door ?? []).filter((minute) => minute.m >= sinceMinute);
  const door = history.door
    ? { minutes: minutes.length, requests: minutes.reduce((sum, minute) => sum + minute.n, 0), decoys: minutes.reduce((sum, minute) => sum + minute.d, 0), framework: minutes.reduce((sum, minute) => sum + minute.ax + minute.nm, 0), bursts: minutes.filter(isBurst).length }
    : null;
  return { coverage, proposals, turnedDown: usesAgents ? [TURNED_DOWN] : [], builtIn: BUILT_IN, baseline14, threshold, door, summary };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Lines of the system's sign-in log → failures and successes. Both the old stamp ("Dec  1 12:00:00") and the ISO one are read. */
export function parseAuthEvents(lines: string[], now: number): AuthEvent[] {
  const out: AuthEvent[] = [];
  for (const line of lines) {
    if (line.length > 600 || !/sshd/.test(line)) continue;
    const failed = /(?:Failed password|Invalid user|authentication failure)[^\n]{0,40}?(?:for (?:invalid user )?|user[= ])([\w.@-]{1,40})[^\n]{0,40}? from ([0-9a-f.:]{3,45})/i.exec(line);
    const accepted = failed ? null : /Accepted (?:password|publickey|keyboard-interactive\S*) for ([\w.@-]{1,40}) from ([0-9a-f.:]{3,45})/i.exec(line);
    const hit = failed ?? accepted;
    if (!hit) continue;
    const at = stampOf(line, now);
    if (!Number.isFinite(at)) continue;
    out.push({ at, ok: Boolean(accepted), user: hit[1], source: hit[2] });
  }
  return out;
}

/** Lines of a web server's access log in the common combined form. */
export function parseAccessLog(lines: string[]): WebHit[] {
  const out: WebHit[] = [];
  for (const line of lines) {
    if (line.length > 4000) continue;
    const hit = /^(\S{3,45}) \S+ \S+ \[(\d{2})\/([A-Z][a-z]{2})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})\] "(?:[A-Z]{3,8}) (\S{1,2000})[^"]{0,20}" (\d{3}) \S+(?: "[^"]{0,2000}" "([^"]{0,600})")?/.exec(line);
    if (!hit || !MONTHS.includes(hit[3])) continue;
    const at = Date.parse(`${hit[4]}-${String(MONTHS.indexOf(hit[3]) + 1).padStart(2, "0")}-${hit[2]}T${hit[5]}:${hit[6]}:${hit[7]}${hit[8].slice(0, 3)}:${hit[8].slice(3)}`);
    if (!Number.isFinite(at)) continue;
    out.push({ at, ip: hit[1], path: hit[9].split("?")[0], status: Number(hit[10]), agent: hit[11] ?? "" });
  }
  return out;
}

/** The time of a log line, in either of the two stamps a system log uses. NaN when the line has none. */
function stampOf(line: string, now: number): number {
  const iso = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/.exec(line);
  if (iso) return Date.parse(iso[1]);
  const old = /^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(line);
  if (!old || !MONTHS.includes(old[1])) return NaN;
  const year = new Date(now).getFullYear();
  const at = new Date(year, MONTHS.indexOf(old[1]), Number(old[2]), Number(old[3]), Number(old[4]), Number(old[5])).getTime();
  // The old stamp has no year: a date that would lie in the future belongs to last year.
  return at > now + DAY ? new Date(year - 1, MONTHS.indexOf(old[1]), Number(old[2]), Number(old[3]), Number(old[4]), Number(old[5])).getTime() : at;
}

/** How many days the lines read cover, counted from the first line that carries a time. At most fourteen. */
export function logDays(lines: string[], now: number): number {
  for (const line of lines.slice(0, 400)) {
    const at = stampOf(line, now);
    if (Number.isFinite(at)) return spanDays(at, now);
  }
  return 0;
}

/**
 * The end of a log, line by line, without holding the whole file: only the lines `keep` wants are
 * kept (at most `max` of them), and the first line that carries a time is noted so that the span
 * read is known even when nothing was kept. Null when the file cannot be read.
 */
async function scanLog(file: string, bytes: number, keep: (line: string) => boolean, max: number, now: number): Promise<{ lines: string[]; days: number } | null> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return null;
    const stream = createReadStream(file, { start: Math.max(0, info.size - bytes), encoding: "utf8" });
    const reader = createInterface({ input: stream, crlfDelay: Infinity });
    const lines: string[] = [];
    let first = NaN;
    let seen = 0;
    for await (const line of reader) {
      seen += 1;
      // The first line may be cut in the middle: its time is not trusted.
      if (!Number.isFinite(first) && seen > 1 && seen < 2000) first = stampOf(line, now);
      if (lines.length < max && line.length < 4000 && keep(line)) lines.push(line);
    }
    return { lines, days: Number.isFinite(first) ? spanDays(first, now) : 0 };
  } catch {
    return null;
  }
}

/** Read what this machine has to replay a detection against. Every part that cannot be read is null, and the report says so. */
export async function readHistory(input: { prisma: PrismaClient; stateDir: string; now?: number }): Promise<{ history: History; available: Record<Telemetry, boolean> }> {
  const now = input.now ?? Date.now();
  const since = new Date(now - 14 * DAY);
  const rows = await input.prisma.auditEvent.findMany({ where: { action: "local_breaker", at: { gte: since } }, select: { at: true } }).catch(() => [] as { at: Date }[]);
  const ledgerDaily = Array.from({ length: 14 }, () => 0);
  for (const row of rows) {
    const index = 13 - Math.floor((now - row.at.getTime()) / DAY);
    if (index >= 0 && index < 14) ledgerDaily[index] += 1;
  }
  const door = await readFile(path.join(input.stateDir, "door-watch.json"), "utf8").then(
    (text) => {
      const json = JSON.parse(text) as { minutes?: unknown };
      if (!Array.isArray(json.minutes)) return null;
      return json.minutes.filter((item): item is DoorMinute => Boolean(item) && typeof (item as DoorMinute).m === "number" && typeof (item as DoorMinute).n === "number").slice(-25_000);
    },
    () => null,
  );
  // A sign-in log can be large and mostly about other things: it is read as a stream and only sshd's lines are kept.
  const isSshd = (line: string) => line.includes("sshd");
  const authLog = (await scanLog("/var/log/auth.log", 128_000_000, isSshd, 200_000, now)) ?? (await scanLog("/var/log/secure", 128_000_000, isSshd, 200_000, now));
  const auth = authLog ? parseAuthEvents(authLog.lines, now) : null;
  const authDays = authLog?.days ?? 0;
  const any = () => true;
  const webLog = (await scanLog("/var/log/nginx/access.log", 48_000_000, any, 300_000, now)) ?? (await scanLog("/var/log/apache2/access.log", 48_000_000, any, 300_000, now)) ?? (await scanLog("/var/log/httpd/access_log", 48_000_000, any, 300_000, now));
  const web = webLog ? parseAccessLog(webLog.lines) : null;
  const webDays = web?.length ? spanDays(web[0].at, now) : 0;
  const processEvents = Boolean(await stat("/var/log/audit/audit.log").catch(() => null));
  const history: History = { now, ledgerDaily, door, auth, authDays, web, webDays, processEvents };
  return { history, available: { "athena-door": door != null, "auth-log": auth != null, "web-access-log": web != null, "process-events": processEvents, "file-events": processEvents, "network-flow": false, "cloud-audit": false } };
}

const RATING_LABEL: Record<Rating, string> = { ready: "估计可以启用", tuning: "要先调", review: "没评，要你看", gap: "缺日志" };
const TELEMETRY_LABEL: Record<Telemetry, string> = {
  "athena-door": "Athena 自己的门",
  "auth-log": "系统登录日志",
  "web-access-log": "网页服务器访问日志",
  "process-events": "进程启动日志",
  "file-events": "文件写入日志",
  "network-flow": "出站连接日志",
  "cloud-audit": "云上的审计日志",
};

export function reportDetections(found: Detections): string {
  const lines: string[] = ["# 检测：我看得见吗", "", found.summary, "", "## 覆盖表", "", "| 技术 | Athena 已经在看 | 这次起草的 | 状态 |", "| --- | --- | --- | --- |"];
  const title = (id: string) => found.builtIn.find((entry) => entry.id === id)?.title ?? found.proposals.find((entry) => entry.id === id)?.title ?? id;
  for (const row of found.coverage) {
    lines.push(`| ${row.technique} ${row.name} | ${row.builtIn.map(title).join("；") || "—"} | ${row.proposed.map(title).join("；") || "—"} | ${row.state === "covered" ? "已经在看" : row.state === "proposed" ? "起草了检测" : row.state === "gap" ? "没有办法" : "不在这台电脑上"} |`);
  }
  lines.push("", "## 起草的检测", "");
  if (!found.proposals.length) lines.push("这份报告里的技术，没有需要另外起草的检测。", "");
  found.proposals.forEach((entry, index) => {
    lines.push(`### ${index + 1}. ${entry.title}（${RATING_LABEL[entry.rating]}）`, "");
    lines.push(`- 看什么：${entry.logic}`);
    lines.push(`- 要哪种日志：${TELEMETRY_LABEL[entry.telemetry]}；每 ${entry.lookbackMin} 分钟看一次`);
    lines.push(`- 对应技术：${entry.techniques.join(" ")}；严重程度：${entry.severity === "high" ? "高" : entry.severity === "medium" ? "中" : "低"}`);
    lines.push(`- 评级的理由：${entry.why}`);
    if (entry.replay) lines.push(`- 回放：${entry.replay.days} 天、${entry.replay.windows} 个窗口，响了 ${entry.replay.alerts} 次（按十四天算 ${entry.replay.equivalent14} 次），单个窗口最多 ${entry.replay.peak} 次，涉及 ${entry.replay.entities} 个来源`);
    lines.push(`- 正常情况下也会响的：${entry.benign.join("；")}`);
    lines.push(`- 怎么调：${entry.tuning.join("；")}`);
    lines.push(`- 局限：${entry.limits.join("；")}`);
    if (entry.existing.length) lines.push(`- Athena 已有的相近检测：${entry.existing.map(title).join("；")}`);
    lines.push("", "```yaml", entry.sigma, "```", "");
  });
  if (found.turnedDown.length) lines.push("## 没有起草的", "", ...found.turnedDown.map((entry) => `- ${entry.title}：${entry.why}`), "");
  lines.push(
    "## Athena 自己的门，过去十四天",
    "",
    found.door
      ? `有请求的分钟数 ${found.door.minutes}，请求 ${found.door.requests} 个；诱饵路径被请求 ${found.door.decoys} 次；攻击框架默认的用户代理出现 ${found.door.framework} 次；一分钟里上百个路径、成堆错误的突发 ${found.door.bursts} 次。`
      : "还没有记录：前置服务器没有跑过，或者是这次才开始记的。",
    "",
  );
  lines.push("## 怎么读这张表", "", `- 「估计可以启用」是估计：回放的次数没有超过这台电脑自己的参照线（过去十四天值守自己报了 ${found.baseline14} 次，参照线取 ${found.threshold} 次）。`, "- 一次没响，只说明它在这里不吵。", "- 规则是 Sigma 格式的草稿，没有一条被启用。要用，拿到你自己的日志系统里，先看过、先调。");
  return lines.join("\n");
}
