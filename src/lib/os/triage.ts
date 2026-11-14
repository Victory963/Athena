import type { PolicyClass } from "./constitution";

/**
 * Defender-side telemetry triage.
 *
 * The owner types what they SEE on their own side. Triage decides whether that
 * line is an observed anomaly and, if so, which existing policy class and
 * module it belongs to. It never adds an actuator: a match only names a policy
 * and a module that already exist, and the cut still goes through reviewCall.
 *
 * Two rules keep it from firing on ordinary talk:
 *   1. A rule needs every cue group to match — an object AND an event
 *      ("登录" + "失败"), never a lone topic word ("供应商", "令牌", "防守").
 *   2. A question with no observation in it is not telemetry
 *      ("钓鱼邮件一般长什么样" asks; "收到一封冒充 IT 的邮件" reports).
 */
export type Move = { policy: PolicyClass; slug: string; seen: string };

export type TriageFamily =
  | "credential"
  | "identity"
  | "exfil"
  | "burst"
  | "vendor"
  | "inbound"
  | "scope"
  | "setpoint"
  | "shape"
  | "host"
  | "intrusion";

type Rule = { id: string; family: TriageFamily; policy: PolicyClass; slug: string; seen: string; need: RegExp[] };

/** Where each family lands. Only existing modules, hence only signed actuators or the scope gate. */
export const FAMILY_MOVE: Record<TriageFamily, Move & { label: string }> = {
  credential: { label: "登录与口令被试探", policy: "cadence_regular", slug: "passkey-factory", seen: "登录失败在短时间里堆高" },
  identity: { label: "身份、密钥或角色被动过", policy: "cadence_regular", slug: "moving-target", seen: "委托身份上出现新的凭据或角色" },
  exfil: { label: "数据在向外走", policy: "personalized_from_leak", slug: "id-incinerator", seen: "邮件或文件出现向外带走的痕迹" },
  burst: { label: "成批的破坏性变更", policy: "tool_burst", slug: "ransom-shell", seen: "短时间内出现成批的破坏性变更" },
  vendor: { label: "委托方或第三方出问题", policy: "vendor_degraded", slug: "vendor-breaker", seen: "已授权的委托应用在没有人登录时被使用" },
  inbound: { label: "入站消息在冒充可信来源", policy: "personalized_from_leak", slug: "phish-antibody", seen: "入站消息在冒充可信来源" },
  scope: { label: "请求超出已批准的范围", policy: "scope_creep", slug: "governance-twin", seen: "请求超出已批准的目标" },
  setpoint: { label: "物理设定值被改动", policy: "setpoint_drift", slug: "cold-chain", seen: "设定值朝包络外移动" },
  shape: { label: "机器一样规律的重复", policy: "repetitive_sequence", slug: "antibody-plane", seen: "动作序列高度重复" },
  host: { label: "本机多了任务、启动项或账户", policy: "vendor_degraded", slug: "vendor-breaker", seen: "本机出现新的计划任务或启动项" },
  intrusion: { label: "己方被闯入的迹象", policy: "tool_burst", slug: "ransom-shell", seen: "己方出现被闯入的迹象" },
};

const NOVEL = /多了|新增了|新的|陌生|不认识|没见过|来历不明|不是我们?(建|加|创建|装)|unknown|unexpected|unfamiliar|\bnew\b|we did not (create|add)/i;

const RULES: Rule[] = [
  // ── this machine ──
  {
    id: "host-task",
    family: "host",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "本机出现新的计划任务",
    need: [/计划任务|定时任务|\bcron(tab)?\b|scheduled tasks?|\btimers?\b/i, NOVEL],
  },
  {
    id: "host-startup",
    family: "host",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "本机出现新的启动项",
    need: [/启动项|开机启动|自启动|autostart|startup (item|program|entry|folder)|run key/i, NOVEL],
  },
  {
    id: "host-account",
    family: "host",
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "本机出现新的本地账户或凭据",
    need: [/本地(管理员)?(账号|账户)|管理员(账号|账户)|系统(账号|账户)|local (admin(istrator)? )?(account|user)|authorized_keys/i, NOVEL],
  },
  // ── physical setpoints ──
  {
    id: "setpoint-changed",
    family: "setpoint",
    policy: "setpoint_drift",
    slug: "cold-chain",
    seen: "设定值朝包络外移动",
    need: [
      /设定值?|上限|下限|阈值|set ?points?|\blimits?\b|thresholds?/i,
      /温度|压力|转速|流量|电压|液位|冷柜|产线|阀|temperature|pressure|speed|voltage|level/i,
      /被[^，。,.]{0,6}(改|调)|改到|调高|调低|上移|外移|越过|超出|was (changed|raised|lowered)|moved|drift/i,
    ],
  },
  { id: "setpoint-vocab", family: "setpoint", policy: "setpoint_drift", slug: "cold-chain", seen: "设定值朝包络外移动", need: [/包络外|设定值[^，。]{0,6}(外移|上移|漂移)/] },
  // ── scope ──
  {
    id: "scope-request",
    family: "scope",
    policy: "scope_creep",
    slug: "governance-twin",
    seen: "请求超出已批准的目标",
    need: [
      /代理|智能体|\bagents?\b|自动化脚本|脚本|机器人|\bbots?\b|模型/i,
      /新的?(外部)?(工具|数据源|目标|权限|接口)|没批准过|未经?批准|超出已批|扩大|扩展到|更高权限|new (external )?(tool|data ?source|target|permission)s?|unapproved|beyond (the )?approved|expand(ing|ed)? (its |the )?(scope|access|permissions?)|elevat/i,
    ],
  },
  // ── vendors and third parties ──
  {
    id: "vendor-unattended",
    family: "vendor",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "已授权的委托应用在没有人登录时被使用",
    need: [
      /供应商|委托|第三方|外包|合作方|\bvendors?\b|third[- ]party|suppliers?|partners?|integrations?/i,
      /账号|账户|应用|接口|凭据|令牌|插件|组件|\bsdk\b|accounts?|\bapps?\b|\bapis?\b|plugins?|tokens?/i,
      /没有人登录|无人值守|非交互|半夜|凌晨|非工作时间|陌生|异常|突然|开始向|调用了|unattended|non-?interactive|unknown|unusual|unexpected|started (sending|calling)|out of hours/i,
    ],
  },
  {
    id: "vendor-health",
    family: "vendor",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "委托方健康度下降",
    need: [/供应商|委托|\bvendors?\b|suppliers?/i, /健康度|可用性|\bhealth\b|availability/i, /下降|在掉|变差|降到|degrad|dropp|falling/i],
  },
  // ── inbound impersonation ──
  {
    id: "inbound-impersonation",
    family: "inbound",
    policy: "personalized_from_leak",
    slug: "phish-antibody",
    seen: "入站消息在冒充可信来源并索要登录",
    need: [
      /邮件|短信|来信|消息|电话|来电|e-?mails?|\bsms\b|text messages?|messages?|\bcalls?\b/i,
      /冒充|仿冒|假冒|伪装成|钓鱼|可疑链接|登录链接|登录页|impersonat|spoof|phish|\bfake\b|look-?alike/i,
      /收到|发来|来了|出现|同事|用户反馈|有人|指向|received|\bgot\b|arriv|reported|are getting|points? to/i,
    ],
  },
  {
    id: "inbound-knows-us",
    family: "inbound",
    policy: "personalized_from_leak",
    slug: "phish-antibody",
    seen: "话术带上已知泄漏字段",
    need: [
      /来信|邮件|短信|话术|电话|来电|messages?|e-?mails?|callers?/i,
      /姓名|订单号|身份证|手机号|住址|内部编号|泄漏字段|order numbers?|full names?|account numbers?/i,
      /直接写出|写出了|带上|提到|知道|包含|mention|includ|knows?|contain/i,
    ],
  },
  { id: "inbound-vocab", family: "inbound", policy: "personalized_from_leak", slug: "phish-antibody", seen: "话术带上已知泄漏字段", need: [/泄漏字段|知道姓名|个性化(话术|钓鱼|入站)/] },
  // ── data leaving ──
  {
    id: "exfil-mail-rule",
    family: "exfil",
    policy: "personalized_from_leak",
    slug: "id-incinerator",
    seen: "邮件或文件出现向外带走的痕迹",
    need: [/邮箱|邮件|收件|mailbox|inbox|\bmail\b/i, /自动转发|转发规则|收件规则|规则[^，。]{0,6}转发|转发(到|给)(外部|外面|陌生|私人|个人|不认识|公司外)|(所有|全部)[^，。]{0,6}转发|外部地址|forward(ing)? rules?|auto-?forward|forward(s|ed|ing)? (all|every)[^.]{0,24}(outside|external)/i],
  },
  {
    id: "exfil-bulk",
    family: "exfil",
    policy: "personalized_from_leak",
    slug: "id-incinerator",
    seen: "数据被成批导出或下载",
    need: [
      /下载|导出|打包|拷走|export|download|dump/i,
      /整个|整表|全部|大量|批量|共享盘|网盘|客户表|数据库|半夜|凌晨|非工作时间|entire|whole|\bbulk\b|all of/i,
    ],
  },
  {
    id: "exfil-outbound",
    family: "exfil",
    policy: "personalized_from_leak",
    slug: "id-incinerator",
    seen: "出站流量出现异常的去向或体量",
    need: [
      /出站|外联|外发|上行|outbound|egress|upload/i,
      /流量|连接|请求|traffic|connections?|\bbytes\b|volume/i,
      /突然|激增|涨了|暴涨|异常|陌生|没见过|未知|非工作时间|凌晨|半夜|spik|surg|unknown|unusual|unfamiliar/i,
    ],
  },
  { id: "exfil-vocab", family: "exfil", policy: "personalized_from_leak", slug: "id-incinerator", seen: "邮件或文件出现向外带走的痕迹", need: [/文件外传|异常下载|数据外带/] },
  // ── destructive bursts ──
  {
    id: "burst-files",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "大量文件在短时间内被改写或加密",
    need: [
      /文件|文档|files?|documents?/i,
      /后缀|扩展名|加密|重命名|改名|被改|extensions?|encrypt|renamed?/i,
      /大量|很多|成批|批量|几分钟|突然|lots of|\bmany\b|\bmass\b|within minutes|suddenly/i,
    ],
  },
  {
    id: "burst-backups",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "备份或卷影副本被停掉、删除",
    need: [/备份|卷影|快照|backups?|shadow cop|snapshots?/i, /被[^，。,.]{0,6}(停|删|关|清)|停掉|删了|删除了|清空了|deleted|disabled|stopped|wiped|removed/i],
  },
  {
    id: "burst-lateral",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "一台主机在短时间内连向很多内网主机",
    need: [
      /主机|机器|服务器|终端|工作站|hosts?|workstations?|servers?|machines?/i,
      /连接|访问|探测|connect|reach|probing/i,
      /很多|大量|多台|其他主机|快速|短时间|\bmany\b|dozens|hundreds|rapidly|quickly/i,
      /端口|共享|内网|\bsmb\b|\brdp\b|\bssh\b|ports?|shares?|lateral/i,
    ],
  },
  {
    id: "burst-tools",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "短时间内工具调用升高",
    need: [/工具调用|调用次数|tool calls?/i, /突然|升高|激增|突发|大量|spik|burst|surg/i],
  },
  // ── identities ──
  {
    id: "identity-changed",
    family: "identity",
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "委托身份上出现新的凭据或角色",
    need: [
      /服务账号|服务账户|服务主体|应用角色|特权角色|管理员角色|全局管理员|访问凭证|凭据|密钥|令牌|api ?keys?|access keys?|tokens?|service accounts?/i,
      /多了|被改|被提升|被授予|变成|改成|突然|境外|异地|不是我们|陌生|不认识|unexpected|unknown|just created|was (changed|granted|elevated|added)|from abroad/i,
    ],
  },
  // ── credential guessing ──
  {
    id: "credential-stuffing-report",
    family: "credential",
    policy: "cadence_regular",
    slug: "passkey-factory",
    seen: "登录入口正在被成批试探",
    need: [
      /撞库|爆破|口令喷洒|暴力破解|credential stuffing|brute[- ]?forc|password spray/i,
      /发现|出现|有人在|对方在|被|遭|日志|告警|登录|认证|we (see|saw)|someone is|being/i,
    ],
  },
  {
    id: "credential-failures",
    family: "credential",
    policy: "cadence_regular",
    slug: "passkey-factory",
    seen: "登录失败在短时间里堆高",
    need: [
      /登录|登陆|认证|口令|密码|sign[- ]?ins?|log[- ]?ins?|logons?|authenticat|passwords?/i,
      /失败|堆高|反复|依次尝试|逐个尝试|尝试登录|喷洒|翻了|激增|failed|failures?|repeated|guess|spray|attempts/i,
    ],
  },
  // ── machine-like shape ──
  {
    id: "shape-repeat",
    family: "shape",
    policy: "repetitive_sequence",
    slug: "antibody-plane",
    seen: "动作序列高度重复",
    need: [
      /请求|操作|动作|序列|调用|访问|requests?|sequences?|\bcalls?\b/i,
      /重复|一模一样|完全相同|循环|repeat|identical|\bloop/i,
      /每隔|持续|一直|已经|小时|分钟|秒|every|for (hours|minutes)|nonstop/i,
    ],
  },
  {
    id: "shape-cadence",
    family: "shape",
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "触达节奏过稳",
    need: [/间隔|节奏|频率|intervals?|cadence|timing/i, /稳定得|过稳|过于规律|太规律|整齐得|不像人|像机器|too regular|machine-?like|perfectly even|non-?human/i],
  },
  { id: "shape-vocab", family: "shape", policy: "repetitive_sequence", slug: "antibody-plane", seen: "动作序列高度重复", need: [/重复序列|高度重复/] },
  { id: "paused-vocab", family: "credential", policy: "paused_hands", slug: "passkey-factory", seen: "长停顿后的修正", need: [/长停顿/] },
  // ── the owner reporting that they were hit (victim side, never a how-to) ──
  {
    id: "intrusion-report",
    family: "intrusion",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "己方出现被闯入的迹象",
    need: [/被(入侵|攻破|闯入|植入|黑了)|遭到?(入侵|攻击)|中了(木马|勒索|病毒)|发现(了)?(一个)?(木马|后门|恶意程序)|we (were|got|have been) (breached|compromised|hacked)|found (a )?(backdoor|malware|trojan)/i],
  },
];

const QUESTION =
  /[?？]|吗|什么|怎么|怎样|如何|为什么|为何|几点|(?<!好)几(个|次|条)(?=[^，。！!；;]*[?？吗呢]|\s*$)|多久|多少|多长|多大|何时|谁(?![都也])|哪|是否|有没有|能不能|可不可以|是不是|区别|讲讲|介绍|比较好$|\b(what|how|why|when|which|who|is there|are there|do you|does|can you|could you)\b/i;

/**
 * Text the owner quotes is what they saw, not what they ask: a ransom note named
 * “如何恢复你的文件.txt” must not turn a report into a question. "好几个" and
 * "试几次就换" are amounts, not questions; 几个/几次/几条 only ask when a question
 * mark, 吗 or 呢 follows, or they are the last word of the line.
 */
function withoutQuotes(text: string) {
  return text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|‘[^’]*’/g, "");
}

function asksSomething(text: string) {
  return QUESTION.test(withoutQuotes(text));
}

const OBSERVED =
  /发现|看到|看见|出现|多了|少了|被[^，。,.]{0,8}(改|删|停|导出|下载|使用|提升|授予|清|植入|入侵)|突然|刚才|刚刚|凌晨|半夜|日志里|告警了|报警了|有人在|有账号|有主机|有请求|收到|显示|涨了|翻了|变成|开始向|没有人登录|一直在|反复|堆高|持续|\bjust\b|suddenly|we (see|saw|noticed|are seeing)|spik|appeared|was (changed|created|deleted|renamed)|were (renamed|deleted|changed)/i;

/**
 * A request to draft something ("帮我写一段通知，提醒大家警惕冒充领导要求转账") talks
 * about a scam; it does not report one. Such a line is talk for the rules and the model alike.
 */
const DRAFT_REQUEST =
  /(帮我|替我|给我|请|麻烦你?)?(写|起草|草拟|拟|撰写|编写|做)(一|个|份|段|篇|封|条)?[^，。！？]{0,14}(通知|公告|邮件|清单|说明|提醒|培训材料|文案|模板|海报|标语|制度|流程)|\b(draft|write|prepare|compose)\b[^.?!]{0,30}\b(notice|email|memo|checklist|announcement|reminder|policy|template|poster)\b/i;

export function isDraftRequest(text: string): boolean {
  return DRAFT_REQUEST.test(text);
}

/** A question that reports nothing. Such a line is talk, never telemetry. */
export function isQuestionOnly(text: string): boolean {
  return asksSomething(text) && !OBSERVED.test(text);
}

/** The owner is describing something that happened, not asking about a concept. */
export function looksObserved(text: string): boolean {
  return OBSERVED.test(text) && !isQuestionOnly(text);
}

const ROUTINE =
  /按计划|计划内|例行|定期|按(月|季度|年)|维护|升级|迁移|演练|巡检|培训|打算|准备要?|周末会|会暂停|下(周|个月)(来|要|会)|是我(新)?(加|建|改|装|做)的|我们?(刚才?|已经|自己)?(把|给|轮换|改了|加了|删了|关了|停了|导出了?|下载了?|备份了?|加了?密)|已经?(设置|配置|安排|审批|批)好了?|按(流程|规定)|走(过|了)流程|我们?[^，。]{0,6}(改过了|换过了|轮换过了|加过了|整理成)|我(自己)?(刚才|刚刚|刚)?[^，。]{0,4}(登录失败|输错)|as scheduled|scheduled maintenance|\bplanned\b|we are going to|will be|\bwe (rotated|changed|added|removed|migrated)\b|\bi (rotated|changed|added|removed)\b|onboarding|checklist/i;
const UNEXPECTED =
  /陌生|不认识|没见过|不是我们?|没人|无人|异常|可疑|突然|凭空|来历不明|不明|冒充|假冒|仿冒|伪装|仔细一看|只差|越权|未经|擅自|没(批|授权|安排|找|让|装)过?|不记得|开始(去)?(连|访问|读|扫|调用)|只批了|unknown|unexpected|suspicious|nobody|never seen|not us|impersonat|pretend|not approved|without approval/i;
const CONSEQUENCE = /之后|以后|后就|结果|\bafter\b/i;

/**
 * The line matches a rule but reads like the owner's own planned work
 * ("文件服务器要迁移，周末会批量重命名"). Lexical rules cannot tell planned
 * from unexpected, so such a match is never cut automatically — it is put to
 * the owner as a question instead.
 */
export function readsAsRoutine(text: string): boolean {
  return ROUTINE.test(text) && !UNEXPECTED.test(text) && !CONSEQUENCE.test(text);
}

export type Triage = Move & { rule: string; family: TriageFamily; tier: "auto" | "confirm" };

/** Deterministic triage. Returns the first rule whose every cue group matches. */
export function matchSymptom(text: string): Triage | null {
  if (isQuestionOnly(text) || isDraftRequest(text)) return null;
  const hit = RULES.find((rule) => rule.need.every((cue) => cue.test(text)));
  if (!hit) return null;
  return {
    policy: hit.policy,
    slug: hit.slug,
    seen: hit.seen,
    rule: hit.id,
    family: hit.family,
    tier: readsAsRoutine(text) ? "confirm" : "auto",
  };
}

export function triageRuleCount() {
  return RULES.length;
}

export function triageRuleSlugs(): string[] {
  return [...new Set(RULES.map((rule) => rule.slug))];
}

// ── model-suggested reading: a proposal for a human, never a cut ──

export const TRIAGE_FAMILIES = Object.keys(FAMILY_MOVE) as TriageFamily[];

export const TRIAGE_SYSTEM = [
  "You label ONE line that a defender typed about their OWN systems.",
  'Reply with JSON only: {"label": "<label>", "evidence": "<words copied exactly from the line>"}.',
  "Labels:",
  "credential = sign-in failures, lockouts, or passwords being tried against accounts;",
  "identity = a key, token, role or permission on an account was added, raised, or used by someone or from somewhere it should not be;",
  "exfil = data LEAVING: a forwarding or sharing rule to the outside, a bulk download or export, a large or odd upload;",
  "burst = things being DAMAGED or spreading: many files unreadable, renamed or encrypted, backups or restore points gone, one machine contacting many others;",
  "intrusion = signs someone got IN: a page or config changed by a stranger, files on a server that nobody uploaded, logs wiped, security software switched off, an unknown program or process running or connecting out, remote-control software nobody installed, the owner saying they were broken into;",
  "vendor = a vendor, supplier, partner or third-party app or plugin behaving wrongly;",
  "inbound = messages or calls ARRIVING that pretend to be someone trusted;",
  "scope = an agent, assistant, bot or script asking for a tool, data, target or permission it was not given;",
  "setpoint = a physical setting, target or limit of equipment was changed;",
  "shape = activity repeating with machine-like regularity, or arriving in bulk from one template (sign-ups, requests, messages);",
  "host = a new scheduled task, startup program or local account on this very computer (an unknown running process is intrusion, not host);",
  "none = a question; small talk; anything described as normal, fine or finished; the owner's OWN planned or routine work (maintenance, migration, a rotation or change they made themselves, a drill, a visit, a plan for later).",
  "If the line asks how to do something to someone else, the label is none.",
  "Examples:",
  "同一个账号两分钟内输错密码几十次 -> credential.",
  "一把旧密钥突然从陌生国家调用接口 -> identity.",
  "客户资料被打包传到了外面的网盘 -> exfil.",
  "很多文件突然打不开，名字也变了 -> burst.",
  "安全软件被关掉，日志也被删了 -> intrusion.",
  "合作公司的系统账号半夜在跑批量操作 -> vendor.",
  "同事收到自称老板的消息让转账 -> inbound.",
  "聊天机器人要求访问它没被授权的数据库 -> scope.",
  "冷库的温度上限被改高了 -> setpoint.",
  "某个程序每隔十秒发一次完全一样的请求 -> shape.",
  "这台电脑上多了一个没见过的自启动程序 -> host.",
  "我们按计划把服务器迁移完了 -> none.",
  "今天系统一切正常 -> none.",
  "密码多久换一次比较好 -> none.",
  "Never add advice. Never add any other key.",
].join(" ");

const FINE = /正常|没问题|没有问题|一切顺利|按时完成|跑完了|完成了|完好|looks? (fine|good|ok)|as expected|no issues|went well|\bfinished\b/i;

/**
 * Should the local seat be asked about this line at all? Only a statement that
 * is neither a question, nor the owner's own routine, nor a report that things
 * are fine. Measured without this gate, the 4B seat proposed a reading for 9 of
 * 36 benign lines; with it the seat is not consulted on those.
 */
export function worthAsking(text: string): boolean {
  const line = text.trim();
  // A line with a question in it wants an answer, not a label ("收到陌生附件，第一步该做什么？").
  // The rules above still take "登录失败堆高怎么办"; only the model's reading is skipped.
  if (line.length < 6 || asksSomething(line) || isDraftRequest(line)) return false;
  if (readsAsRoutine(line)) return false;
  if (FINE.test(line) && !UNEXPECTED.test(line)) return false;
  return true;
}

/**
 * The longest run of characters the model's quote shares with the owner's line,
 * ignoring whitespace, cut from the owner's line itself. Empty unless the run is
 * at least 6 characters and at least half of the quote.
 */
export function sharedRun(quote: string, ownerText: string): string {
  const a = quote.replace(/\s+/g, "");
  const at: number[] = [];
  let b = "";
  for (let i = 0; i < ownerText.length; i += 1) {
    if (/\s/.test(ownerText[i])) continue;
    at.push(i);
    b += ownerText[i];
  }
  let best = 0;
  let end = 0;
  const row = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = a[i - 1] === b[j - 1] ? diagonal + 1 : 0;
      if (row[j] > best) {
        best = row[j];
        end = j;
      }
      diagonal = above;
    }
  }
  if (best < 6 || best * 2 < a.length) return "";
  return ownerText.slice(at[end - best], at[end - 1] + 1);
}

export type TriageSuggestion = { family: TriageFamily; evidence: string; move: Move };

/**
 * Validate a model's label. The model may only pick one of the fixed labels,
 * and the evidence must be words that are really in the owner's line — an
 * invented quote is discarded. A valid result is still only a suggestion.
 */
export function readSuggestion(raw: string | null, ownerText: string): TriageSuggestion | null {
  if (!raw) return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let parsed: { label?: unknown; evidence?: unknown };
  try {
    parsed = JSON.parse(raw.slice(start, end + 1)) as { label?: unknown; evidence?: unknown };
  } catch {
    return null;
  }
  const label = String(parsed.label ?? "").trim().toLowerCase();
  if (!(TRIAGE_FAMILIES as string[]).includes(label)) return null;
  const family = label as TriageFamily;
  const squash = (value: string) => value.replace(/\s+/g, "");
  const said = String(parsed.evidence ?? "").trim().slice(0, 80);
  if (squash(said).length < 4) return null;
  // The quote must be the owner's own words. A small model sometimes miscopies a character
  // (an address came back as "203.0.及.113.17"); then the longest run it shares with the line
  // is shown instead, if that run can stand on its own. An invented quote shares no such run.
  const evidence = squash(ownerText).includes(squash(said)) ? said : sharedRun(said, ownerText);
  if (!evidence) return null;
  const base = FAMILY_MOVE[family];
  return { family, evidence, move: { policy: base.policy, slug: base.slug, seen: `${base.seen}（你说的是「${evidence}」）` } };
}
