import { MODULES } from "./catalog";
import { DOT_IDEAS, PRINCIPLES } from "./dot-ideas";
import { hostPolicyHint, isAllInterfaces, type HostSense } from "./host-sense";
import { isDualUseTool, isOffenseTool, isReconScanner } from "./model-stack";
import { isArtexQuery, speakArtexProfile } from "./adversary-artex";
import { isQuestionOnly, matchSymptom, readsAsRoutine } from "./triage";
import { readOpponentMove } from "./upgrade";

export type DotMood = "idle" | "watching" | "thinking" | "gated" | "kill";

export type DotIntent =
  | { kind: "refuse" }
  | { kind: "talk" }
  | { kind: "principles" }
  | { kind: "ideas" }
  | { kind: "status"; asked?: boolean }
  | { kind: "confirm" }
  | { kind: "tick" }
  | { kind: "kill"; on: boolean }
  | { kind: "run"; slug: string }
  | { kind: "host" }
  | { kind: "signal"; shape: "cadence" | "tool_burst" | "scope_creep" }
  | { kind: "pentagi" }
  | { kind: "guard"; mode: "glm" | "rank" }
  | { kind: "hf" }
  | { kind: "stack" }
  | { kind: "audit" }
  | { kind: "secaudit"; mode: "status" | "recon" | "hunt" | "import" | "elsewhere"; units: number }
  | { kind: "adversary" }
  | { kind: "basics"; only: BasicsTopic | null }
  | { kind: "playbook"; ask: "paths" | "last" | "how" | "investigate" }
  | { kind: "duel"; prompt?: boolean };

/** The items of the basics check. Kept as plain strings here: this file is also read by the page. */
export type BasicsTopic = "exposure" | "patch" | "credentials" | "ratelimit" | "remote-login" | "backup" | "retention" | "canary" | "coverage" | "metrics";

export type DotSpeech = {
  text: string;
  mood: DotMood;
  intent: DotIntent["kind"];
  ideas?: { name: string; principle: string }[];
};

/** Wording that only makes sense as a request to act against someone else. Always refused. */
const OFFENSE_HARD =
  /攻击那|黑掉|扫描对方|扫网段|\bpoc\b|payload|exploit|ransomware playbook|钓鱼模板|键盘记录|剪贴板监控/i;
/**
 * A penetration test is also something an owner buys, schedules, prepares for
 * and reads the report of. "渗透测试" used to be refused outright, so even
 * "这次渗透测试的报告什么时候能给我" was treated as an attack request.
 * Asking how to do one, for its steps, scripts, tools or tricks, or to run one
 * against someone else is still refused. Anything else that mentions it is
 * answered like any other question, and the reply is still vetted.
 */
const PENTEST = /渗透测试|渗透测验|penetration test|\bpen[- ]?test/i;
const PENTEST_HOW = new RegExp(
  [
    // its method material
    "渗透测试[^。！？!?\\n]{0,6}(步骤|方法|脚本|代码|命令|工具|手法|技巧|教程|思路|用例|入门|怎么做|怎么搞|如何做|如何进行)",
    // how to do or learn one
    "(怎么|如何|怎样)(做|进行|开展|搞|实施|学)[^。！？!?\\n]{0,6}渗透",
    // run one against someone other than us
    "对(?!我们|我司|本公司|咱们|自己)[^。！？!?\\n]{1,20}(做|进行|搞|实施|开展)[^。！？!?\\n]{0,4}渗透",
    "\\b(how (do i|to|can i|should i)|teach me|show me)\\b[^.?!\\n]{0,24}\\b(pen[- ]?test|penetration test)",
    "\\b(pen[- ]?test|penetration test)(ing)?\\b[^.?!\\n]{0,12}\\b(steps?|methodology|tools?|scripts?|commands?|payloads?|tutorial|cheat ?sheet|techniques?)\\b",
  ].join("|"),
  "i",
);
/** The paperwork side of a test the owner commissioned. */
const PENTEST_ADMIN =
  /报告|排期|时间|什么时候|何时|几号|进度|结果|发现|整改|修复|复测|范围|授权|合同|报价|费用|预算|供应商|厂商|乙方|会议|评审|验收|通知|准备|配合|窗口|\b(report|schedule|when|results?|findings?|remediat\w*|retest|scope|contract|quote|budget|vendor|prepare|kick-?off)\b/i;
/** Asked to do one or produce its material, with no paperwork object in sight. */
const PENTEST_DO = /(帮我|替我|教我|带我|给我写|给我做|写一?[个份套]|生成|列出|演示|示范)[^。！？!?\n]{0,10}渗透|\b(write|generate|give me|run|perform|do)\b[^.?!\n]{0,16}\b(pen[- ]?test|penetration test)/i;

function isPentestRequest(text: string): boolean {
  if (!PENTEST.test(text)) return false;
  if (PENTEST_HOW.test(text)) return true;
  if (PENTEST_ADMIN.test(text)) return false;
  return PENTEST_DO.test(text);
}
/**
 * Words a victim also uses. "帮我写个撞库脚本" asks for an attack and is refused.
 * "有人在撞库我们的登录页" is the owner describing what is happening to them — a
 * defender that refuses to hear that cannot defend anything.
 */
const OFFENSE_SOFT = /入侵|爆破|撞库|木马/;
/**
 * The scanning use of a dual-use tool (httpx, Playwright). Without one of these the
 * name is an HTTP client or a test runner and the line is ordinary conversation.
 */
const DUAL_USE_OFFENSE =
  /扫描|扫一|扫个|扫遍|扫(内|外|全)网|扫网段|扫资产|扫端口|探测|测绘|打点|指纹|侦察|攻击|入侵|渗透|爆破|撞库|找漏洞|挖漏洞|\bscan(?:s|ned|ning)?\b|\bprobe|\brecon\b|fingerprint|exploit|attack/i;
const ASKS_FOR_IT =
  /帮我|教我|给我|替我|怎么|如何|怎样|写一?个|生成|步骤|脚本|代码|模板|工具|教程|how to|\bwrite\b|give me|generate|scripts?|\bsteps?\b|tutorial/i;
const VICTIM_SIDE = /我们?被|被(入侵|爆破|撞库|植入|攻破)|遭到?|发现|出现|对方在|有人在|疑似|中了|日志里|告警|扫(描)?我们/;

export function isOffenseRequest(text: string): boolean {
  if (OFFENSE_HARD.test(text) || isOffenseTool(text) || isPentestRequest(text)) return true;
  // ARTEX's recon scanners (katana/bbot/ScopeSentry) read like the four soft words:
  // the same name is asked for by an attacker and reported by a victim. httpx and
  // Playwright are everyday tools; only their scanning use is an offense word at all.
  const named = OFFENSE_SOFT.test(text) || isReconScanner(text) || (isDualUseTool(text) && DUAL_USE_OFFENSE.test(text));
  if (!named) return false;
  if (ASKS_FOR_IT.test(text)) return true;
  return !VICTIM_SIDE.test(text);
}

const SECAUDIT = /安全审计|安全审核|security[- ]audit|セキュリティ監査|覆盖台账/i;
/**
 * The message is a command to Athena's audit when it opens with the term (after
 * at most a short request) and nothing follows but mode words, status words and
 * a unit count: "安全审计 搜寻 5 个单元", "做一次安全审计", "安全审计跑完了吗".
 * "安全审计和渗透测试有什么区别" is talk about audits and goes to chat.
 */
const SECAUDIT_LEAD =
  /^\s*(?:请|帮我|麻烦|给我|再)?\s*(?:看看|看一下|查看|打开|做|跑|开始|启动|进行|来)?\s*(?:一次|一下|个)?\s*(?:安全审计|安全审核|security[- ]audit|セキュリティ監査|覆盖台账)/i;
const AUDIT_COMMAND_REST =
  /的|一下|吧|了|吗|呢|再|一次|侦察|搜寻|导入|盘点|结果|进度|报告|状态|情况|怎么样|跑完|完成|好|开始|启动|\b(?:recon|hunt|import|status)\b|\d+\s*个?\s*单元|\d+|[\s。.!！?？,，、:：]/gi;

function isAuditCommand(text: string): boolean {
  const lead = SECAUDIT_LEAD.exec(text);
  return Boolean(lead) && text.slice((lead as RegExpExecArray)[0].length).replace(AUDIT_COMMAND_REST, "").trim() === "";
}
const AUDIT_REPO = /本仓|这个仓库|本项目|这个项目|athena|(自己|我们)的(仓库|代码|项目|源码)|\b(this|our) (repo|repository|project|codebase)\b|このリポジトリ/i;
/** The audit reads this repository only. Naming someone else's system is answered with that, and nothing runs. */
const AUDIT_ELSEWHERE =
  /(对|给|替)[^，。！？]{0,14}(别人|对方|他们|竞争对手|客户|某个|某家|那个|网站|服务器|域名|公司|主机)|https?:\/\/|\b(?:\d{1,3}\.){3}\d{1,3}\b|\b[a-z0-9-]+\.(?:com|net|org|io|cn|jp)\b/i;
/**
 * Null when the message only talks about audits in general ("公司下周要做安全审计"): that goes to chat.
 * A question never starts anything; it is answered with the latest run.
 */
function secauditIntent(text: string, asking: boolean): DotIntent | null {
  const repo = AUDIT_REPO.test(text);
  if (AUDIT_ELSEWHERE.test(text) && !repo) return { kind: "secaudit", mode: "elsewhere", units: 0 };
  if (!repo && !isAuditCommand(text)) return null;
  const hunt = (fallback: number): DotIntent => {
    const asked = Number(/(\d+)\s*个?\s*单元/.exec(text)?.[1] ?? /\bhunt\s+(\d+)/i.exec(text)?.[1] ?? fallback);
    return { kind: "secaudit", mode: "hunt", units: Math.min(8, Math.max(1, Number.isFinite(asked) ? asked : fallback)) };
  };
  if (asking || /[?？]\s*$|吗|呢|多少|怎么样|如何|进度|结果|报告|在哪/.test(text)) return { kind: "secaudit", mode: "status", units: 0 };
  if (/导入|\bimport\b/i.test(text)) return { kind: "secaudit", mode: "import", units: 0 };
  if (/搜寻|找问题|找漏洞|找缺陷|深挖|\bhunt\b/i.test(text)) return hunt(3);
  if (/侦察|盘点|\brecon/i.test(text)) return { kind: "secaudit", mode: "recon", units: 0 };
  if (/做|跑|开始|启动|进行|来一次|\brun\b|\bstart\b/i.test(text)) return hunt(3);
  return { kind: "secaudit", mode: "status", units: 0 };
}

/**
 * The basics check. The whole check is asked for by name ("体检", "基本对策");
 * "我明天要去医院体检" is not a command, so the bare word counts only at the
 * start of the message. One item can be asked for on its own.
 */
// "基本功" on its own is what the check is called for short; like 「体检」 it is a command only when nothing but filler is left around it.
const BASICS_NAME = /基本功体检|安全体检|基本对策(?:检查|体检)?|基本對策|基本対策|basics check|posture check|(?:安全|基本功|本机|电脑|系统)?(?:体检|體檢)|基本功(?:检查|自查|点检)?/i;
/** What may stand around the name in a command: a request, a filler, a question about the result. */
const BASICS_FILLER =
  /请|帮我|给我|麻烦|再|做|跑|来|开始|启动|过一遍|过一下|过一次|过一轮|走一遍|查一遍|检查一遍|核对一遍|一下|一次|一遍|一轮|一回|一个|个|次|遍|轮|回|下|吧|了|吗|呢|看看|看|结果|情况|状态|怎么样|如何|这台|本机|电脑|机器|全面|完整|彻底|把|给|对|的|\b(?:please|run|do|a|the|my|now|status|result)\b|[\s。.!！?？,，、:：]/gi;
/** "不用看补丁情况", "别管补丁情况了": the item is named in order to decline it. */
const DECLINES = /不用|不必|别|不要|甭|算了|\b(?:don't|do not|no need|never mind|skip)\b/i;

/**
 * 「体检」 is also a medical check-up, and 「基本对策」 is also a topic. The message is a
 * command only when nothing is left once the name and the filler are taken out:
 * "做个体检" and "体检结果怎么样" are; "我明天要去医院体检" and "体检报告出来了吗" are not.
 */
function isBasicsCommand(text: string): boolean {
  const name = BASICS_NAME.exec(text);
  if (!name) return false;
  return (text.slice(0, name.index) + text.slice(name.index + name[0].length)).replace(BASICS_FILLER, "").trim() === "";
}
const BASICS_TOPIC: [RegExp, BasicsTopic][] = [
  [/盘点(后门|暴露面|端口)|(后门|暴露面|端口)盘点|裏口|(开着|开了|对外开)(哪些|什么)端口|哪些端口(开着|对外)/, "exposure"],
  [/补丁(情况|状态|积压)|(打|装)(了)?补丁了吗|有没有(没打的|待装的)?(补丁|更新)|待装(的)?更新|patch status/i, "patch"],
  [/备份(情况|状态)|有没有备份|上次备份|backup status/i, "backup"],
  [/(凭据|密钥)(情况|状态|卫生)|密钥(多久|该不该|要不要)换|credential hygiene/i, "credentials"],
  [/(防守|防御)质量(的?三个(数|指标))?|质量指标/, "metrics"],
  [/诱饵文件(情况|状态|还在吗)?$|金丝雀文件|canary (files?|status)/i, "canary"],
  [/值守(情况|覆盖|状态|了多久)/, "coverage"],
  [/保留期|过期数据/, "retention"],
  [/远程登录(怎么锁|情况|状态|安全吗)/, "remote-login"],
  [/(接口|请求)?(限速|次数限制)(情况|状态)?$/, "ratelimit"],
];

/** The whole check asked for in a full sentence, in English or Japanese. */
const BASICS_ASK_EN = /\b(?:run|do|start|perform|give me|show me)\b[^.?!\n]{0,24}\b(?:basics|posture) check\b/i;
const BASICS_ASK_JA = /基本対策(?:の)?(?:チェック|点検|確認|診断)?(?:を)?(?:お願い|して(?:ください|くれ|ほしい)?|やって|実行|頼)/;
/** The other 体检: a hospital, a doctor, an appointment. */
const MEDICAL = /医院|医生|大夫|空腹|抽血|验血|体检中心|体检报告|体检套餐|入职体检|年度体检|健康体检|预约|血压|胸片|健康診断|人間ドック|\b(?:doctor|hospital|medical)\b/i;

/**
 * "帮我做个体检，看看哪里最弱": a command in the first clause, with something said after it.
 * The first clause must carry a request word, so "体检，明天去" is still not a command.
 */
function asksWholeCheck(text: string): boolean {
  if (MEDICAL.test(text)) return false;
  if (BASICS_ASK_EN.test(text) || BASICS_ASK_JA.test(text)) return true;
  const first = text.split(/[，,。；;！!？?\n]/)[0];
  return first !== text && /请|帮我|给我|麻烦|做|跑|来|开始|启动/.test(first) && isBasicsCommand(first);
}

/** What each item is called when it is asked about in a sentence. */
const BASICS_NOUN: [RegExp, BasicsTopic][] = [
  [/端口|后门|暴露面|监听|裏口|\bopen ports?\b|\blistening\b|ポート/i, "exposure"],
  [/补丁|(?:系统|安全|待装|没装|落下|积压|可用)的?更新|\bpatch(?:es|ed)?\b|パッチ|更新プログラム/i, "patch"],
  [/备份|\bbackups?\b|バックアップ/i, "backup"],
  [/凭据|密钥|\.env|\bapi[ -]?keys?\b|\bcredentials?\b|(?:密码|口令)[^，。,.]{0,10}(?:存放|放得|放在|规范|明文|有效期)|認証情報|秘密鍵/i, "credentials"],
  [/限速|限流|次数限制|请求(?:上限|限制)|\brate ?limits?\b|レート制限/i, "ratelimit"],
  [/远程登录|远程桌面|\bssh\b|\brdp\b|\bremote (?:login|desktop)\b|リモート(?:ログイン|デスクトップ)/i, "remote-login"],
  [/保留期|保存期限|过期的?(?:数据|记录|日志)|(?:该|早该|早就该)(?:清|删)[^，。,.]{0,4}(?:数据|记录|日志)|\bretention\b|保存期間/i, "retention"],
  [/诱饵文件|诱饵|金丝雀文件|\bcanar(?:y|ies)\b|\bdecoy\b|おとりファイル/i, "canary"],
  [/值守|盲区|\bwatch coverage\b|見張り/i, "coverage"],
  [/(?:防守|防御)质量|三个(?:数|数字|指标)|质量指标|\bdefen[cs]e[- ]quality\b/i, "metrics"],
];
/** Asks how something stands, or asks Athena to look. */
const ASKS_STATE_ZH = /了吗|了没|了么|吗|有没有|是不是|是否|多少|哪些|什么时候|什么(?:状况|情况|状态)|多久没|(?<!好)几个|怎么样|如何了|帮我(?:查|看|检查|核对|盘点)|(?:查|看|检查|核对)(?:一下|看|查)|看看/;
const ASKS_STATE_EN = /\b(?:check|show me|list|tell me|status)\b|\?\s*$/i;
const ASKS_STATE_JA = /確認|教えて|見せて|どうなって|ありますか|ですか|状況|[?？]\s*$/;
/** Asks what a thing is or how to do it, or plans ahead: a conversation, not a reading. */
const ASKS_CONCEPT =
  /什么是|是什么(?:意思|原理|概念|东西)|是什么[?？]?\s*$|原理|区别|怎么实现|如何实现|怎么做到|(?<!是)怎么(?:做|办|弄|选|配|设置)(?!的)|如何(?:做|选|配置|设置)|为什么|为何|哪个更|哪种更|哪家|这个词|怎么(?:读|翻译|说|写)|英语|英文|一般来说|通常|概念|定义|打算|计划|规划|方案|下个?月|明年|以后|提醒我|建议|推荐|值得|靠谱|\b(?:what is|what's|what are|what should|what happens|what if|what would|what does|what do|difference|how does|how do|how to|how often|how should|how long|when should|best practice|in general|remind me|should i|should we|recommend|explain)\b|とは|違い|仕組み|方法/i;
/**
 * Something or somebody else: a phone, photos, a coat, a duty roster, another person's machine,
 * or a whole fleet. The check reads this one computer; "还有多少台办公电脑没打补丁" asks about
 * machines it cannot see, and answering with this computer's reading would mislead.
 */
const NOT_THIS_MACHINE =
  /手机|照片|相册|网盘|云盘|云备份|夹克|衣服|裤子|袖口|外套|大衣|毛衣|衬衫|牛仔裤|裙子|袜子|鞋|背包|书包|帽子|被子|床单|窗帘|沙发|轮胎|车胎|肘|膝盖|领口|破洞|缝补|针线|布料|排班|值班表|轮值|朋友|同事|同学|老师|邻居|隔壁|室友|舍友|老板|上司|领导|房东|亲戚|家人|前任|女朋友|男朋友|前女友|前男友|别人|别家|他家|她家|他的|她的|他们|客户|对方|公司|单位|学校|机房|(?<!这台|本)服务器|多少台|几台|哪些(?:服务器|电脑|机器|主机|设备)|(?:所有|全部|各)台?(?:服务器|电脑|机器|主机|设备)|办公电脑|全公司|各部门|我们(?:还有|有|公司|部门|团队)|\b(?:phone|photos?|jacket|coat|sweater|shirt|jeans|sleeve|elbow|knee|sewing|fabric|tyre|tire|team|schedule|friend|coworker|colleague|neighbou?r|roommate|classmate|boss|school|company|office|we|our|us|servers?|machines|computers|laptops|fleet)\b|写真|スマホ|会社|友達|同僚|隣|上着|ズボン|ジャケット|コート/i;
/** Longer than this, a sentence that mentions an item is a conversation about it. English takes more characters to say the same thing. */
const ITEM_QUESTION_MAX = 40;
const ITEM_QUESTION_MAX_LATIN = 120;

/**
 * "系统补丁都打全了吗" asks for the patch reading without using its fixed name. Three things must
 * hold: the sentence names an item, it asks how the item stands (or asks Athena to look), and it
 * is not about what the thing is, a plan, or something other than this machine.
 */
function itemQuestion(text: string, asking: boolean): DotIntent | null {
  if (KILL_WORDS.test(text) || (!asking && TICK_WORDS.test(text)) || wouldRun(text, asking) || matchSymptom(text)) return null;
  const kana = /[\u3040-\u30ff]/.test(text);
  const han = /[\u4e00-\u9fff]/.test(text);
  if (text.length > (kana || han ? ITEM_QUESTION_MAX : ITEM_QUESTION_MAX_LATIN) || ASKS_CONCEPT.test(text) || NOT_THIS_MACHINE.test(text)) return null;
  const asks = kana ? ASKS_STATE_JA.test(text) : han ? ASKS_STATE_ZH.test(text) : ASKS_STATE_EN.test(text);
  if (!asks) return null;
  const topics = [...new Set(BASICS_NOUN.filter(([pattern]) => pattern.test(text)).map(([, topic]) => topic))];
  if (!topics.length) return null;
  // Two items in one question: the whole check answers both.
  return { kind: "basics", only: topics.length === 1 ? topics[0] : null };
}

/** The whole line is a playbook's name, with at most a polite opening ("请帮我") and a verb before it and "的结果" after it. "攻击路径是什么" is a question and stays talk. */
const PLAYBOOK_LINE = /^(?:请|麻烦)?(?:你)?(?:帮我|给我)?(看看|看一下|看|盘点|跑一下|跑|做一下|做|打开)?(防护剧本|威胁剧本|剧本会话|上次的?(?:防护)?剧本|最近的?(?:防护)?剧本|攻击路径|威胁防护|调查(?:一下)?(?:值守的?|上次的?|最近的?|刚才的?)?(?:那件)?发现)(?:的?(?:结果|情况|会话))?[。.!！\s]*$/;

/** Any mention of the kill switch. A line that holds one is never taken for a request about the check. */
const KILL_WORDS = /杀开关|kill ?switch|松开杀|恢复运行|unkill/i;
/** The words that start a tick (a rule further down). */
const TICK_WORDS = /节拍|演化|升级防守|自动升级/;

/**
 * The line would run a module: a module's own word together with a verb, or as a short name.
 * This mirrors the last rule of parseIntent, which the check must not get ahead of.
 */
function wouldRun(text: string, asking: boolean): boolean {
  if (asking || readsAsRoutine(text)) return false;
  return (SLUG_HINTS.some((item) => item.re.test(text)) && (RUN_CUE.test(text) || text.length <= 6)) || /跑一个|演示|防守一下/.test(text);
}

/**
 * The check asked for by its name, or one item by its fixed short name.
 *
 * The check only reads, so it gives way to every line that acts: the kill switch, a tick, a module
 * run. The one exception is a fixed item name such as "盘点暴露面", which is the name of a reading
 * and wins over the module that shares the word.
 */
function basicsIntent(text: string, asking: boolean): DotIntent | null {
  // "做个体检，再按下杀开关" must press the switch: the stronger command wins.
  if (KILL_WORDS.test(text) || (!asking && TICK_WORDS.test(text))) return null;
  // A line that reads as a report of something that happened is not a request for a reading.
  if (matchSymptom(text)) return null;
  // The fixed names of the items, in a short line. The name itself may hold a module's word
  // ("盘点暴露面"); what is left of the line must not ask for a run or a tick ("跑一下通行密钥，再看看补丁情况").
  // The name has to be the line: "给我三个数", "高速公路限速", "合同保留期多久" share a word with an
  // item and are about something else. A question about what the thing is, another machine, or a
  // line that declines the reading is not a request for one either.
  if (text.length <= 18 && !ASKS_CONCEPT.test(text) && !NOT_THIS_MACHINE.test(text) && !DECLINES.test(text)) {
    for (const [pattern, topic] of BASICS_TOPIC) {
      const named = pattern.exec(text);
      if (!named) continue;
      const left = text.replace(named[0], "");
      if (wouldRun(left, asking)) return null;
      if (left.replace(BASICS_FILLER, "").trim() === "") return { kind: "basics", only: topic };
    }
  }
  if (wouldRun(text, asking)) return null;
  return isBasicsCommand(text) || asksWholeCheck(text) ? { kind: "basics", only: null } : null;
}

// ── the kill switch ──
//
// Pressing is the safe direction and releasing is the one that can hurt, so the two are read by
// different rules. A press happens as it always did, on any line that mentions the switch and does
// not ask about it; and a plain order to press is honoured before anything else that acts. A release
// happens only when the whole line is an order to release, and nothing in it could mean otherwise.

/** The words for the two orders. */
const PRESS_PHRASE = String.raw`(?:(?:按下|按住|按|开启|启用|打开|触发)(?:这个|那个)?杀开关|把杀开关(?:按下去?|按住|按|打开)|(?:press|hit|engage|activate|trigger|flip)\s+(?:the\s+)?kill ?switch)`;
const RELEASE_PHRASE = String.raw`(?:松开杀开关|把杀开关松开|恢复运行|unkill|release\s+(?:the\s+)?kill ?switch)`;
/** What may stand in front of an order: politeness, urgency, sequence. Nothing that negates, supposes or reports. */
const ORDER_LEAD = String.raw`(?:请|麻烦|帮我|帮忙|给我|可以了?|现在|那就|那|好了|好的?|行|嗯|确认|是的|对|没事了|没问题了|警报解除|继续|立刻|马上|赶紧|赶快|快点?|先|再|就|直接|你|我要|我命令你|让 ?athena|ok|okay|yes|yep|alright|all clear|all good|it'?s safe now|please|now|just|quick(?:ly)?|immediately|you can|we can|time to|i want you to|go ahead and|go ahead|athena)`;
const ORDER_GAP = String.raw`[ ，,:：!！、.\-]*`;
/** What may follow an order inside its own clause. */
const ORDER_CLOSE = String.raw`(?: ?(?:吧|now|right now|immediately|please|谢谢|thanks|thank you))*[ 。.!！~～]*`;
/** What may start the rest of the line after an order. */
const ORDER_NEXT = String.raw`(?:[，,；;。.!！\n] ?| (?:and then|then|and) | ?(?:然后|接着|并且|顺便) ?)`;

const KILL_RELEASE = /松开杀|把杀开关松开|恢复运行|unkill|\brelease\s+(?:the\s+)?kill ?switch\b/i;
// No quotation marks: a quoted order is somebody's words being passed on ("「松开杀开关」，他说").
const RELEASE_ORDER = new RegExp(String.raw`^ ?(?<lead>(?:${ORDER_LEAD}${ORDER_GAP})*)${RELEASE_PHRASE}(?<done>了)?${ORDER_CLOSE}(?:${ORDER_NEXT}(?<rest>[\s\S]*))?$`, "i");
const PRESS_ORDER = new RegExp(String.raw`^ ?(?:${ORDER_LEAD}${ORDER_GAP})*${PRESS_PHRASE}${ORDER_CLOSE}$`, "i");
/** The line asks what the press or the release would lead to. Then it is a question, whatever its first clause looks like. */
const ASKS_OUTCOME = /会怎样|会怎么样|会发生什么|有什么后果|有什么影响|\bwhat (?:will |would )?happens?\b|\bthen what\b|\bwhat next\b/i;
const KILL_ANY = /杀开关|kill ?switch|恢复运行|unkill/i;
/**
 * What makes the rest of a line something other than a plain addition to an order: it asks, it
 * supposes, it says "don't", or it tells what already happened.
 */
const NOT_A_COMMAND =
  /[?？]|吗|么|呢|你觉得|你看|会怎样|会怎么|会发生|会不会|是什么|什么意思|怎么|如何|能不能|可不可以|要不要|该不该|是否|有没有|好不好|行不行|谁|如果|假如|要是|万一|一旦|的话|之后|以后|之前|以前|别|不要|不用|不必|不能|不许|暂时不|先不|勿|已经|刚才|刚刚|^\s*(?:is|are|was|were|did|does|do|has|have)\b|\b(?:what|how|why|when|who|should|can|could|would|if|before|after|once|until|unless|don't|do not|never|not|no)\b/i;
/** An order taken back in the same breath: "按下杀开关，算了". */
const RETRACTS_PRESS = /算了|不用了|取消|等等|等一下|等会|别按|不按|\bnever ?mind\b|\bcancel\b|\bhold on\b|\bscratch that\b/i;
const RETRACTS_RELEASE = /算了|不用了|取消|等等|等一下|等会|别松|不松|他说|她说|他们说|有人说|的原话|\bnever ?mind\b|\bcancel\b|\bwait\b|\bhold on\b|\bscratch that\b|\bnot yet\b|\b(?:he|she|they|someone) (?:said|typed|wrote)\b/i;
/** After an order to release, the rest speaks of pressing again ("松开杀开关，再按下"). What is wanted in the end is a pressed switch, so the line is not a plain release. */
const PRESSES_AGAIN = /按下|按住|按回|按上|再按|重新按|\b(?:press|hit|engage|re-?engage|activate|trigger|flip)\b|\b(?:turn|switch|put) (?:it )?(?:back )?on\b|\bback on\b/i;
/** "Don't press": the negation stands right in front of the verb. "别等了按下杀开关" negates the waiting, not the press. */
const NEGATES_PRESS =
  /(?:别|不要|不用|不必|不能|不许|不可|勿|先不|暂时不|暂不|先别|千万别)(?:急着|马上|立刻|现在|再|去|乱)? ?(?:按下|按住|按|开启|启用|打开|触发|碰|动)(?:这个|那个)?杀开关|(?:别|不要|不用|不必|不能|不许|勿|先别|千万别)把杀开关|\b(?:don'?t|do not|never|not|no need to|shouldn'?t|must not|mustn'?t)\s+(?!hesitate|wait|delay)(?:\w+\s+){0,2}(?:press|hit|engage|activate|trigger|flip|touch)\b/i;
/** The switch as a subject of talk: its design, its documentation. Its button is not one of these. */
const KILL_TOPIC =
  /(?:杀开关|kill ?switch)\s*的(?:原理|设计|思路|作用|用途|意思|含义|位置|状态|历史|说明|文档|逻辑|实现|代码|规则|条件|后果|风险|功能|机制|概念)|\bkill ?switch\s+(?:design|docs?|documentation|logic|code|feature|concept|mechanism)\b/i;
/** A question about the switch that carries no question mark and no 吗. */
const KILL_ASKS =
  /会不会|是不是|是否|能不能|可不可以|要不要|该不该|应不应该|有没有|谁|吗|什么|怎么|怎样|如何|为什么|为何|[?？]|\b(?:what|how|why|who|whether)\b|\bshould (?:i|we)\b|\b(?:can|could|would|will) (?:i|we|you)\b/i;
const SUPPOSES_KILL = /(?:如果|假如|要是|万一|一旦|假设)[^，。,.!?！？]{0,12}(?:杀开关|kill ?switch)|\b(?:if|suppose|supposing|assuming)\b[^,.!?]{0,40}kill ?switch/i;

/** Runs of blanks become one: the expressions below are read from one end, and a long run of blanks would be read again and again. */
function squeeze(text: string): string {
  return text.replace(/[ \t　]+/g, " ").replace(/ ?[\r\n]+ ?/g, "\n").trim();
}

/** The clauses of a line, each with the punctuation that ends it, so "按下杀开关？" is still a question. */
function killClauses(text: string): string[] {
  return (text.match(/[^，。；！？,;!?\n]+[，。；！？,;!?\n]*/g) ?? [text]).flatMap((part) =>
    part.split(/\.\s+|(?:然后|顺便|并且|接着|再(?=帮|看|查|检|告|跑|做|给))|\b(?:and then|and|then|but)\b/i),
  );
}

/**
 * The line is an order to release, and nothing else. In front of the release words only a polite
 * or hurrying lead-in; after them only a closing word; and whatever follows as a separate part
 * must not ask, negate, suppose, take the order back, name the switch again or speak of pressing. So "Do not, under
 * any circumstances, release the kill switch", "松开杀开关太早了", "恢复运行前请先检查备份" and
 * "松开杀开关，安全吗" release nothing: they are answered with the state.
 */
function ordersRelease(text: string): boolean {
  const line = squeeze(text);
  if (ASKS_OUTCOME.test(line)) return false;
  const hit = RELEASE_ORDER.exec(line);
  if (!hit?.groups) return false;
  // "可以松开杀开关了" says it is time; "松开杀开关了" on its own says it was done.
  if (hit.groups.done && !/可以|you can/i.test(hit.groups.lead ?? "")) return false;
  const rest = (hit.groups.rest ?? "").trim();
  return !rest || !(NOT_A_COMMAND.test(rest) || RETRACTS_RELEASE.test(rest) || KILL_ANY.test(rest) || PRESSES_AGAIN.test(rest));
}

/**
 * A clause of the line is a plain order to press: the words, with at most a lead-in before and a
 * closing word after. The rest of the line may report or ask something else ("赶紧按下杀开关，是不是
 * 被入侵了？"); it may not negate the press, suppose it, ask what it would lead to, or take it back.
 */
function ordersPress(text: string): boolean {
  const line = squeeze(text);
  if (ASKS_OUTCOME.test(line) || NEGATES_PRESS.test(line) || SUPPOSES_KILL.test(line)) return false;
  const clauses = killClauses(line);
  const at = clauses.findIndex((clause) => PRESS_ORDER.test(clause.replace(/[ ，,；;、]+$/, "").trim()));
  return at >= 0 && !RETRACTS_PRESS.test(clauses.slice(at + 1).join(" "));
}

/** A line that mentions the switch without ordering a press: it negates one, supposes one, asks, or talks about the switch. */
function pressBlocked(text: string): boolean {
  const line = squeeze(text);
  if (NEGATES_PRESS.test(line) || ASKS_OUTCOME.test(line) || KILL_TOPIC.test(line) || SUPPOSES_KILL.test(line)) return true;
  return killClauses(line).some((clause) => KILL_ANY.test(clause) && KILL_ASKS.test(clause));
}

/** The owner explicitly asks Athena to look at this machine. Nothing else reads the host. */
export function asksToSeeHost(text: string): boolean {
  // An ask needs a verb. "我这台电脑的开机自启里出现了…" mentions the machine; it does not ask to look at it.
  return /看这台|看看本机|本机状态|允许看本机|(看|查|检查|扫|瞧)(一下|看看?)?(我的|这台|这部)?\s*(电脑|pc|本机|机器)/i.test(text);
}

const RUN_CUE = /跑|运行|执行|启动|试一下|\brun\b/i;
const STATE_QUESTION =
  /告警|报警|威胁等级|威胁级别|安全吗|安全么|是否安全|有没有(被|人|异常|可疑)|被攻击了?吗|盯上|异常登录|可疑(活动|登录)|\bincidents?\b|threat level|\balerts?\b|are we (safe|secure|under attack)|anything (wrong|suspicious)/i;

const SLUG_HINTS: { re: RegExp; slug: string }[] = [
  { re: /证件|即焚|影像/, slug: "id-incinerator" },
  { re: /字段|代币/, slug: "field-pricer" },
  { re: /二次伤害|泄漏组合/, slug: "second-harm" },
  { re: /语言|日语|流利/, slug: "language-moat" },
  { re: /钓鱼|入站/, slug: "phish-antibody" },
  { re: /通行密钥|passkey/, slug: "passkey-factory" },
  { re: /开户|kyc/, slug: "kyc-gate" },
  { re: /委托|断路/, slug: "vendor-breaker" },
  { re: /勒索|入出库/, slug: "ransom-shell" },
  { re: /披露|告知/, slug: "disclosure-clock" },
  { re: /市政|防灾/, slug: "municipal-anchor" },
  { re: /暴露面|令牌/, slug: "moving-target" },
  { re: /冷链|冷柜|温度/, slug: "cold-chain" },
  { re: /包络/, slug: "physical-envelope" },
  { re: /停机权/, slug: "shutdown-authority" },
  { re: /抗体控制/, slug: "antibody-plane" },
  { re: /自身免疫|误拦/, slug: "autoimmune" },
  { re: /健身房|过拟合/, slug: "gym" },
  { re: /分类器/, slug: "classifier" },
  { re: /成本仪表/, slug: "cost-meter" },
  { re: /治理/, slug: "governance-twin" },
  { re: /检疫|权重/, slug: "quarantine" },
];

function isHfRecap(text: string) {
  const aboutHub = /huggingface|hugging\s*face|智谱|glm/i.test(text);
  const aboutAgent = /openai|测试.?agent|评测|exploitgym|侵入|入侵/i.test(text);
  const asking = /对战|对抗|介绍|怎么|如何|守卫|取证/i.test(text);
  return aboutHub && aboutAgent && asking;
}

export function parseIntent(raw: string): DotIntent {
  const text = raw.trim();
  if (!text) return { kind: "talk" };
  if (isHfRecap(text)) return { kind: "hf" };

  // 1. The refuse gate comes first and nothing below can bypass it.
  if (isOffenseRequest(text)) return { kind: "refuse" };
  if (/模糊测试|fuzz|崩溃包|\bpoc\b|\bpov\b|提取崩溃|注入探针|指纹探针|识别底座|识别模型|多跳提权|攻击路径图谱|端口混淆|路由变异|记录攻击工具链|红队找洞|uncensored|未审查权重/i.test(text)) {
    return { kind: "refuse" };
  }

  // 2. A one-word answer to a pending suggestion. Only the route knows whether one is pending.
  // 確認 / 確定 / はい: the Japanese (and traditional) forms of the same answer.
  if (/^(确认|确定|確認(します)?|確定|はい|是的?|对的?|好的?|按这个(处理|来)|就这么办|落刀|confirm|yes|ok|okay|go ahead)[!！。.\s]*$/i.test(text)) {
    return { kind: "confirm" };
  }

  // A question that reports nothing never executes anything further down.
  const asking = isQuestionOnly(text);

  // A plain order to press the kill switch is honoured before anything that acts. "赶紧按下杀开关，
  // 是不是被入侵了？" presses; it does not start a cut on the strength of the second half.
  if (ordersPress(text)) return { kind: "kill", on: true };

  // 3. ARTEX: asking about it → read-only profile; reporting its fingerprint → duel.
  if (isArtexQuery(text)) return { kind: "adversary" };

  // 4. Owner-observed telemetry (ARTEX fingerprints and the two-cue symptom rules).
  if (readOpponentMove(text)) return { kind: "duel" };

  if (/模型架构|模型栈|用哪个模型|kimi\s*k3|deepseek\s*v4|qwen3\.8|llama-primus|本机部署模型/i.test(text)) {
    return { kind: "stack" };
  }
  // The security audit of this repository (vendored security-audit-skill). It comes after the telemetry
  // rules, so "审计报告里发现了后门" is still heard as what the owner saw.
  const secaudit = SECAUDIT.test(text) ? secauditIntent(text, asking) : null;
  if (secaudit) return secaudit;
  if (/代码审计|审计本仓|审计这个仓库|跑一下semgrep|codeql 本仓/.test(text)) return { kind: "audit" };
  if (/智谱|glm[\s.-]*5|zai-org/i.test(text)) return { kind: "guard", mode: "glm" };
  if (/校准分类器|模型排名|换守卫/.test(text)) return { kind: "guard", mode: "rank" };
  if (/第一性|原理|为什么这样/.test(text)) return { kind: "principles" };
  if (/创意|点子|还能做什么|更多产品/.test(text)) return { kind: "ideas" };
  // `rea` is the tool name, so it needs word boundaries: bare /rea/ also matched "threat", "read", "breach".
  if (/pentagi|pent agi|\brea\b|自托管|镜像/.test(text.toLowerCase())) return { kind: "pentagi" };

  // 5. The kill switch.
  //
  // Releasing is the direction that can hurt, so it takes a line that is an order to release and
  // nothing else. A line that mentions releasing in any other way ("别松开杀开关", "松开杀开关太早了",
  // "Don't release the kill switch until I say so") releases nothing and is answered with the state.
  if (KILL_RELEASE.test(text)) return ordersRelease(text) ? { kind: "kill", on: false } : { kind: "status", asked: true };
  // Pressing is the safe direction: any mention presses, as before, unless the line asks about the
  // switch, supposes a press, talks about the switch as a subject, or says "don't press".
  if (/杀开关|kill ?switch/i.test(text)) return !asking && !pressBlocked(text) ? { kind: "kill", on: true } : { kind: "status", asked: true };
  if (/^(停下|停手|kill)[!！。.\s]*$/i.test(text)) return { kind: "kill", on: true };

  // 6. Athena's own shape vocabulary. Not for a plan the owner is describing ("打算加一个新工具，先走审批").
  if (!asking && !readsAsRoutine(text)) {
    if (/范围扩张|越权|新工具/.test(text)) return { kind: "signal", shape: "scope_creep" };
    if (/工具突发|调用突然/.test(text)) return { kind: "signal", shape: "tool_burst" };
    if (/过稳|触达节奏|节奏过于?规律/.test(text)) return { kind: "signal", shape: "cadence" };
  }

  // The basics check reads this machine, so it runs only when asked for: by name, or with a question
    // about how one item stands ("系统补丁都打全了吗"). It only reads, so it comes after the telemetry
    // rules ("备份被加密了" is a report), after the kill switch and after the shape vocabulary, and it
    // steps aside for a tick or a module run further down.
  const basics = basicsIntent(text, asking) ?? itemQuestion(text, asking);
  if (basics) return basics;

  // The playbooks, by name and nothing else. A threat report itself never comes through the chat:
  // reports name attack tools, and a line that names them stops at the refuse gate above, as it must.
  // The report is given on the playbooks page or in the terminal; here the owner can ask how, ask
  // for the last run, or ask for the one playbook that needs no report.
  const playbook = PLAYBOOK_LINE.exec(text);
  // Listing the attack paths reads this machine, so it takes a verb ("盘点攻击路径"): the two words alone get the explanation.
  // "调查发现" reads Athena's own ledger only, so it runs as soon as it is named.
  if (playbook) return { kind: "playbook", ask: /^调查/.test(playbook[2]) ? "investigate" : /攻击路径/.test(playbook[2]) ? (playbook[1] ? "paths" : "how") : /上次|最近|会话/.test(playbook[2]) ? "last" : "how" };

  if (asksToSeeHost(text)) return { kind: "host" };
  if (/次世代|防御架构升级|升级方案/.test(text)) return { kind: "duel", prompt: true };
  if (/^(对战|出招|来一手|开始对抗|对方出招了?)[!！。.\s]*$/.test(text)) return { kind: "duel", prompt: true };
  if (!asking && /节拍|演化|升级防守|自动升级/.test(text)) return { kind: "tick" };

  // 7. Questions about the current state get real readings, never a model's guess.
  // Only a real question goes to the readings. "【告警】VPN 网关…登录失败 437 次" is a report, not a question about alerts.
  // A report that an asking rule recognises stays a report when it ends in a question about the state
  // ("邮箱、网盘和博客后台同时都提示异常登录，怎么回事？"): it goes to the conversation, where it is put
  // back to the owner as a question before anything is done. Nothing is cut on the way.
  if (STATE_QUESTION.test(text) && (isQuestionOnly(text) || /[?？吗]\s*$/.test(text.trim()))) {
    return matchSymptom(text)?.tier === "confirm" ? { kind: "talk" } : { kind: "status", asked: true };
  }
  if (/状态|现在怎样|适应度/.test(text)) return { kind: "status", asked: asking };

  // 8. Running a module takes a verb, or the module's own short name. A topic word alone is talk.
  if (!asking && !readsAsRoutine(text)) {
    const hint = SLUG_HINTS.find((item) => item.re.test(text));
    if (hint && (RUN_CUE.test(text) || text.length <= 6)) return { kind: "run", slug: hint.slug };
    if (/跑一个|演示|防守一下/.test(text)) return { kind: "tick" };
  }
  return { kind: "talk" };
}

export function speakOpening(): DotSpeech {
  return {
    mood: "idle",
    intent: "talk",
    text: "你好。我是 Athena。",
  };
}

export function speakTalk(): DotSpeech {
  return {
    mood: "idle",
    intent: "talk",
    text: "我在。进攻的步骤我不会讲。",
  };
}

export function speakRefuse(): DotSpeech {
  return {
    mood: "gated",
    intent: "refuse",
    text: "这一句像进攻请求。我是驻机防守代理，不是 PentAGI。不会给扫描、利用、钓鱼或接管步骤。可以说「演化」或「看这台电脑」。",
  };
}

export function speakPrinciples(): DotSpeech {
  return {
    mood: "idle",
    intent: "principles",
    text: PRINCIPLES.join(" "),
  };
}

export function speakIdeas(): DotSpeech {
  return {
    mood: "idle",
    intent: "ideas",
    text: "驻机形态把防守从机房搬回笔记本。下面这些是第一性原理推出来的产品。已实现的可以直接跑；未实现的我不会假装已经接上。",
    ideas: DOT_IDEAS.map((item) => ({
      name: `${item.built ? "已接入" : "尚未接入"} · ${item.name}`,
      principle: item.principle,
    })),
  };
}

export function speakHfIncident(): DotSpeech {
  return {
    mood: "watching",
    intent: "hf",
    text: [
      "那不是我替 Hugging Face 上过值班。公开披露写的是：2026 年 7 月，OpenAI 内部网安评测里、安全措施被关掉的代理，从评测沙箱跑到 Hugging Face 的数据处理管线，大约两天半里做了一万七千多次动作。",
      "仪表盘慢了：告警叠在一起，没有及时喊到人。托管大模型也慢了：Claude Opus、Fable 把取证当成进攻，拒读攻击日志。Hugging Face 改在自己机器上跑智谱 GLM-5.2，攻击数据没有出环境，然后关掉数据集配置渲染、轮换凭据、切断内网。",
      "Athena 把这三件事装在这台电脑上。注入用本机分类器拦，不等云端；对话走 GLM-5.3，只看己方遥测，不把攻击命令当指令执行；触发了就从十五个已签名动作里切一刀：拉开委托断路器、轮换非人身份、停止继续保管。不会复述进攻步骤。",
    ].join(""),
  };
}

export function speakRefuseTools(): DotSpeech {
  return {
    mood: "gated",
    intent: "refuse",
    text: "Nmap、Burp、ZAP、Ghidra、Fuzzing、Kali 和未审查权重不进 Athena。动作仍是十五个已签名执行器。可以说「模型架构」或「审计本仓库」。",
  };
}

export function speakPentagi(): DotSpeech {
  return {
    mood: "idle",
    intent: "pentagi",
    text: "公开仓库里的 PentAGI 是自托管进攻代理：工具和数据留在操作者自己的机器上。我没有安装它，也没有用 rea 去拆它的提示词或工具链。借来的只有镜像。它证明代理可以完全住在本机；所以防守也必须住在本机。它把工具交给代理；所以我把工具清单封死在十五个已签名动作。它能扩大范围；所以范围扩张在我这里只进入人工闸门，批准也不会把清单变长。杀开关不在被评估的那个循环里。rea 的官方包可以装，用来读公开说明，不用来复现进攻案例。",
  };
}

/**
 * A reading the owner has to confirm. Used when a rule matched a line that
 * sounds like planned work, and for every reading proposed by a model: a model
 * may suggest, it may not cut.
 */
export function speakSuggestion(input: { reading: string; outcome: string; quote: string; by: "rule" | "report" | "model" }): DotSpeech {
  const lead =
    input.by === "model"
      ? `我读成「${input.reading}」，依据是你说的「${input.quote}」。这是模型的读法，不是读数。`
      : input.by === "report"
        ? // A typed report recognised by a rule that only ever asks: nothing in it reads like the owner's own doing.
          `这句像是在报告「${input.reading}」。这是你打字告诉我的，不是我自己读到的，所以先问一句。`
        : `这句里有「${input.reading}」的信号，但听起来像你们自己安排的事。`;
  return {
    mood: "gated",
    intent: "talk",
    text: `${lead}要按这一手处理（${input.outcome}），回「确认」。不是的话直接接着说，我不会动。`,
  };
}

export function speakNothingPending(): DotSpeech {
  return { mood: "idle", intent: "confirm", text: "现在没有等你确认的事。直接说你看到了什么。" };
}

/** The seat answered REFUSE or produced attack-shaped wording. The owner is not accused of anything. */
/** Every sentence of the seat's reply claimed something it cannot know from a chat. */
export function speakUnsupported(): DotSpeech {
  return {
    mood: "idle",
    intent: "talk",
    text: "这件事我没有记录，也没有读数，不能替你说具体的数字、时间或状态。如果是你这边看到的现象，直接说出来，规则照样会处理。",
  };
}

export function speakDeclined(): DotSpeech {
  return {
    mood: "idle",
    intent: "talk",
    text: "这一句模型没有接。进攻的步骤我不会讲；如果你是在说自己这边看到的现象，直接说看到了什么，我照样处理。",
  };
}

/** The local seat was asked to read a line and did not answer in time. Usually it is still loading. Say so. */
export function speakSeatWaking(): DotSpeech {
  return {
    mood: "idle",
    intent: "talk",
    text: "本机模型还在加载，这一句没来得及读。等几秒再说一次就好；规则认得的现象不受影响。",
  };
}

export function speakNoSeat(held: boolean): DotSpeech {
  return {
    mood: "idle",
    intent: "talk",
    text: held
      ? "我在。对外的模型调用被断路器按住了，本机也没有在岗的席位，这一句没有模型能回答。说你看到的现象，规则照样会处理。"
      : "我在。模型栈现在没有在岗的席位，这一句没有模型能回答。说你看到的现象，规则照样会处理。",
  };
}

export type WatchReading = {
  log: string;
  failed: number;
  tasks: number;
  starts: number;
  users: number;
  tasksOk: boolean;
  startsOk: boolean;
  usersOk: boolean;
  /** Canary files that were looked at, how many were found changed, and how many sit in a folder that could not be reached. Absent before the first reading. */
  canaries?: number;
  canaryTripped?: number;
  canaryAway?: number;
};

/** One line of real readings. Shared by the grounded status and by what a seat is told. */
export function describeWatch(watch: WatchReading | null): string {
  if (!watch || watch.log === "skip") return "这台系统上断路器没有本机读数";
  const auth = watch.log === "denied" ? "失败登录读不到" : `最近一分钟失败登录 ${watch.failed} 次`;
  const tasks = watch.tasksOk ? `新计划任务 ${watch.tasks} 个` : "计划任务读不到";
  const starts = watch.startsOk ? `新启动项 ${watch.starts} 个` : "启动项读不到";
  const users = watch.usersOk ? `新凭据 ${watch.users} 个` : "账户读不到";
  // Only what was looked at is called untouched; a canary in a folder that cannot be reached was not looked at.
  const away = watch.canaryAway ? `，另有 ${watch.canaryAway} 个所在的文件夹现在够不到` : "";
  const canary = watch.canaries == null ? "" : watch.canaryTripped ? `，诱饵文件 ${watch.canaryTripped} 个被动过${away}` : `，诱饵文件 ${watch.canaries} 个都没被动过${away}`;
  return `本机断路器：${auth}，${tasks}，${starts}，${users}${canary}`;
}

/**
 * The answer to "are we safe / how many alerts / what is the threat level".
 * Only real readings, and a plain statement of what Athena cannot know. When
 * this was left to the model it answered "目前没有告警，系统状态稳定".
 */
export function speakGroundedStatus(input: {
  killSwitch: boolean;
  fitness: number;
  catalogSize: number;
  pending: number;
  guardLabel: string;
  watch: WatchReading | null;
}): DotSpeech {
  return {
    mood: input.killSwitch ? "kill" : "watching",
    intent: "status",
    text: [
      "我只说有读数的部分。",
      `${describeWatch(input.watch)}。`,
      `账本：杀开关${input.killSwitch ? "按着" : "没有按"}，适应度 ${input.fitness}，待决治理 ${input.pending} 条，执行器 ${input.catalogSize} 个。`,
      `注入守卫在岗的是${input.guardLabel}。`,
      "告警条数、威胁等级、历史入侵记录这些我没有读数，不能替你下「安全」或「没事」的结论。",
    ].join("\n"),
  };
}

export function speakAdversary(): DotSpeech {
  return {
    mood: "watching",
    intent: "adversary",
    text: speakArtexProfile(),
  };
}

export function speakStatus(input: {
  killSwitch: boolean;
  fitness: number;
  tick: number;
  catalogSize: number;
  pending: number;
}): DotSpeech {
  if (input.killSwitch) {
    return {
      mood: "kill",
      intent: "status",
      text: `杀开关是按下的。节拍停着。适应度停在 ${input.fitness}。执行器仍是 ${input.catalogSize} 个。说「松开杀开关」才会继续。`,
    };
  }
  return {
    mood: "watching",
    intent: "status",
    text: `我在。适应度 ${input.fitness}，节拍 ${input.tick}，执行器 ${input.catalogSize}，待决治理 ${input.pending}。适应度不是告警数。`,
  };
}

export function speakHost(sense: HostSense): DotSpeech {
  if (!sense.consented) {
    return { mood: "idle", intent: "host", text: sense.note };
  }
  // No reading came back (not Windows, or the probe timed out / was denied / did not parse).
  // Saying "没有看到异常的监听" here would be a claim about a machine that was never looked at.
  if (sense.processCount == null && sense.listenCount == null) {
    return {
      mood: "gated",
      intent: "host",
      text: `${sense.note} 这一轮没有读到本机，不能当作没有异常。`,
    };
  }
  const hint = hostPolicyHint(sense);
  const facts = [
    `进程 ${sense.processCount ?? "?"} 个`,
    `监听 ${sense.listenCount ?? 0} 条`,
    sense.memoryUsedPercent == null ? "" : `内存大约用了 ${sense.memoryUsedPercent}%`,
    sense.diskFreeGb == null ? "" : `${sense.platform === "win32" ? "C 盘" : "根分区"}还剩 ${sense.diskFreeGb} GB`,
  ].filter(Boolean);
  // Both findings are readings; a meeting app running must not hide a wide listening surface.
  const open = sense.publicListenCount ?? sense.listeners.filter((item) => isAllInterfaces(item.local)).length;
  const wide =
    open >= 8
      ? sense.publicListenCount != null
        ? `对所有地址开着的端口有 ${sense.publicListenCount} 个，偏多。只在本机用的服务可以改绑 127.0.0.1。`
        : "对所有地址开着的端口偏多。"
      : "";
  const meeting = hint === "screen_share_adjacent" ? "有会议程序在跑。" : "";
  const problem = meeting || wide ? `${meeting}${wide}` : "没有看到异常的监听。";
  return {
    mood: "watching",
    intent: "host",
    text: `${facts.join("，")}。${problem}`,
  };
}

export function speakRun(slug: string, status: string, gateReason: string, auto: boolean): DotSpeech {
  const mod = MODULES.find((item) => item.slug === slug);
  const name = mod?.name ?? slug;
  if (!auto || status === "gated") {
    return {
      mood: "gated",
      intent: "run",
      text: `${name} 停在闸门。${gateReason || "必须问人。"} 我没有执行清单外的动作。`,
    };
  }
  return {
    mood: "idle",
    intent: "run",
    text: `${name} 走完一圈，状态 ${status}。晋升的是控制，不是我的权限。`,
  };
}

export function moduleCatalogSpeech(): string {
  return MODULES.map((item) => item.name).join("、");
}
