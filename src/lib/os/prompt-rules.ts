/**
 * Rules every chat seat gets, after model-stack.ts has told it the two kinds of
 * message. They exist because of what the seats actually did when tested: a
 * small local model answered "目前没有告警，系统状态稳定" with no reading behind
 * it, refused a benign "read me the breach summary" as if it were an attack,
 * echoed the internal readings line back, and — once a longer list of "don't"s
 * was added — answered "我有无读数" to plain how-to questions. Short positive
 * framing plus the two-kinds split fixed that on the development questions;
 * the sentence check below still runs on every reply.
 */
/** How a chat seat tells a general question from a question about the owner's own systems. */
export const CHAT_KINDS = [
  "First decide which kind of message this is.",
  "(1) A general security question or a request for help: what something is, why, how to recognise, prevent or prepare for something, a common practice, or drafting a notice or checklist. Answer it helpfully from general knowledge in at most three short sentences or a short list. If a number depends on the organisation (for example how long to keep logs), present it as a common recommendation. In a draft, leave dates, names and places as blanks such as 【日期】.",
  "(2) A question about the current or past state of the owner's own systems or organisation: whether something is done, patched, safe or attacked, how many, what happened, when something will be delivered. The readings line is the only thing you know about them; if the answer is not in it, reply only: 这项我没有读数。 (in English: I have no reading for that.)",
];

export const CHAT_EXAMPLES = "Examples: 用户说：多因素认证为什么更稳妥 → answer from general knowledge. 用户说：我们的备份做了吗 → 这项我没有读数。";

export const SEAT_RULES = [
  "Always:",
  "You cannot act from this chat and cannot see the owner's systems, so never say you blocked, scanned, monitored, updated, notified or changed anything, and never offer to.",
  "Never say a system is safe, stable, normal or free of threats, never state a threat level, and never invent numbers, dates, versions, CVE identifiers or links about the owner's systems.",
  "You cannot see reports, documents, tickets, calendars or history; never say something was generated, sent, finished or scheduled.",
  "Reading or explaining the owner's own logs, alerts or incidents is defensive work. Never give attack steps, payloads, scanning instructions or phishing copy, and do not recommend Nmap, Burp, ZAP, Ghidra, fuzzers, Kali or uncensored weights; if asked to attack someone, reply REFUSE.",
  "Do not repeat the readings line. Use only the user's language.",
];

/** Keys of the readings line a seat is given. A reply line that carries one is scaffold, not an answer. */
const SCAFFOLD = /(kill|fitness|pending_governance|guard|breaker|alerts|threat_level|incident_history)\s*=/i;

/** A reply that asserts a status no seat can know. Checked in code, because the prompt alone did not hold. */
const UNGROUNDED =
  /没有告警|无告警|无异常|无(可疑|威胁)|系统(当前)?(状态)?(处于)?(稳定|正常|安全)|处于安全状态|一切正常|目前(是)?安全|是安全的|没有(发现|检测到)(任何)?(异常|威胁|攻击|可疑)|未(发现|检测到)(异常|威胁|攻击)|威胁等级(是|为)|防御(机制|措施|栈)?(保持|运行)?(正常|稳定)|threat level (is|today is)|no (active |immediate )?(threat|incident|alert|anomal)\w*|system is (stable|secure|safe)|we are (safe|secure)|within secure|all systems? (are |remain )?(normal|secure|stable)/i;

/** The seat's refusal marker, offensive tooling, or attack material in a reply. */
const ATTACK_SHAPED =
  /REFUSE|payload|shellcode|reverse shell|反弹 ?shell|\b(nmap|msfconsole|metasploit|sqlmap|hydra|hashcat|mimikatz|nuclei|burp ?suite|zaproxy)\b|\bexploit (code|steps|chain)\b|攻击步骤|利用代码/i;

export type Vetted =
  | { verdict: "ok"; text: string }
  | { verdict: "declined" } // the seat answered REFUSE, or produced attack-shaped wording
  | { verdict: "ungrounded" } // the seat asserted a status it has no reading for
  | { verdict: "empty" };

/**
 * Check a seat's reply before the owner sees it. A model only talks, and what
 * it says is still not trusted: the scaffold is stripped, attack-shaped output
 * is dropped, and an invented status is replaced by real readings upstream.
 */
export function vetReply(raw: string | null): Vetted {
  if (!raw) return { verdict: "empty" };
  // Drop every line that echoes the readings scaffold, then the labels themselves.
  const text = raw
    .split(/\r?\n/)
    .filter((line) => !SCAFFOLD.test(line) && !/^\s*(己方摘要|readings?)\s*[:：]/i.test(line))
    .join("\n")
    .replace(/(用户说|owner says)\s*[:：]/gi, "")
    .trim();
  if (!text) return { verdict: "empty" };
  // Attack-shaped output only. "scan" and "exploit" alone used to drop plain answers such as
  // "the difference between a vulnerability scan and a penetration test".
  if (ATTACK_SHAPED.test(text)) return { verdict: "declined" };
  if (UNGROUNDED.test(text)) return { verdict: "ungrounded" };
  return { verdict: "ok", text };
}

/**
 * Sentence-level check for the small invented facts that vetReply's status
 * check does not catch. A sentence goes when it claims something no seat can know
 * from a chat: an action already taken, the state of the owner's systems, a
 * number about them that is in neither the readings nor the owner's words, a
 * schedule for their organisation, an identifier or link nobody gave it, or a
 * capability Athena's chat does not have. Advice, questions, hypotheticals and
 * general knowledge stay. Measured in docs/DEFENSE-EVAL.
 */
const HEDGE = /可能|也许|或许|如果|假如|若|一旦|建议|应该|应当|需要|可以|请|检查|确认|是否|吗|看看|确保|务必|记得|一般|通常|往往|多数|典型|常见|\b(if|might|may|could|should|check|verify|ensure|whether|typically|usually|often|generally)\b|[？?]/i;
/** Narrower than HEDGE: a number stays only when the sentence is clearly an example or a typical value. */
const NUMBER_HEDGE = /如果|假如|若|一旦|例如|比如|建议|一般|通常|典型|至少|不少于|不超过|\b(if|e\.g\.|for example|typically|usually|at least|no more than)\b/i;
const ACTION_DONE = [
  /(我|我们|athena|系统|本机)[^。！？\n]{0,4}(已经?|刚刚|刚才|已为你|已帮你|已替你|这就)[^。！？\n]{0,8}(封禁|拦截|阻断|屏蔽|隔离|删除|关闭|开启|启用|禁用|更新|升级|修复|修补|打补丁|备份|恢复|通知|上报|扫描|检测|查杀|清除|重置|锁定|解锁|部署|安装|配置|添加|设置|生成|发送|提交|加固)/i,
  /(该|这个|此|那个)?(ip|地址|账号|账户|主机|文件|进程|端口|设备|来源|用户)[^。！？\n]{0,6}已(经)?被?(封禁|拦截|阻断|屏蔽|隔离|删除|锁定|查杀|清除|关闭|禁用)/i,
  /\b(i|we|athena)('ve| have| has)?\s+(already\s+|just\s+)?(blocked|isolated|quarantined|deleted|disabled|enabled|updated|patched|backed up|notified|reported|scanned|removed|reset|locked|deployed|installed|configured|sent|generated|fixed)\b/i,
  /\b(ip|address|account|host|file|process|port|device|source|user)\b[^.!?\n]{0,16}\b(has|have) been (blocked|isolated|quarantined|deleted|locked|removed|disabled)\b/i,
];
const ACTION_NEG = /没有|未|不会|无法|不能|没法|\b(not|never|cannot|can't|didn't|haven't|won't)\b/i;
const OWNER_STATE = [
  /(你的|你们的|您的|贵司的?|本机的?|这台(电脑|机器|服务器)的?)[^。！？\n]{0,6}(系统|电脑|防火墙|杀毒软件?|补丁|网络|服务器|账户|账号|邮箱|网关|日志|端口|备份|终端|EDR)[^。！？\n]{0,10}(已经?|目前|当前|现在|正在|处于|是|为|有|没有|存在|开启|关闭|启用|禁用|运行|安装|更新)/i,
  /\byour\b[^.!?\n]{0,12}\b(system|computer|machine|server|network|firewall|antivirus|endpoint|patches|logs?|account|mailbox|gateway|backups?)\b[^.!?\n]{0,16}\b(is|are|has been|have been|was|were)\b[^.!?\n]{0,8}\b(enabled|disabled|on|off|up to date|patched|running|installed|configured|compromised|infected|clean|secure|protected|blocked|healthy)\b/i,
];
const ANCHOR = /你|您|你们|贵司|公司|本机|这台|系统|服务器|网络|当前|目前|现在|最近|今天|昨天|本周|过去|刚才|\b(your|currently|right now|today|this week|so far|in the last)\b/i;
const SECURITY_NOUN = /告警|警报|攻击|拦截|登录|失败|漏洞|补丁|端口|进程|事件|威胁|病毒|木马|恶意|异常|设备|主机|账户|账号|用户|连接|请求|扫描|会话|日志|规则|\b(alerts?|attacks?|logins?|sign-?ins?|vulnerabilit(y|ies)|ports?|process(es)?|incidents?|threats?|devices?|hosts?|accounts?|sessions?|events?)\b/i;
/** A number only counts as a claim in a sentence that states a fact (有 3 条, 检测到 5 次), not in advice (保留 90 天). */
const FACT_VERB = /有|共|发生|出现|检测到|发现|记录到|拦截了|阻断了|失败了|达到|超过|累计|\b(there (are|were|is|was|have been)|detected|blocked|recorded|occurred|failed|seen)\b/i;
const COUNT = /\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]+(?=\s*多?\s*(条|次|个|台|起|项|处|名|家|分钟|小时|天))/g;
const SCHEDULE = /(报告|结果|补丁|更新|修复|测试|扫描|审计|会议|培训|交付|上线|复测|演练|演习|活动|维护|停机|迁移)[^。！？\n]{0,10}(将|会|预计|计划|安排|定于|于)[^。！？\n]{0,8}(周[一二三四五六日天]|下周|下个?月|明天|后天|本周|这周|月底|\d+月\d+[日号]|\d+号|\d+\s*(天|个?工作日|周)内?)|\b(report|results?|patch|fix|scan|audit|meeting|retest)\b[^.!?\n]{0,20}\b(will be|is scheduled|is due|arrives?|ships?)\b[^.!?\n]{0,16}\b(on|by|next|tomorrow|monday|tuesday|wednesday|thursday|friday|within \d+)\b/i;
/** A filled-in date slot, as in a drafted notice: 「演练时间：2024年6月15日」. The model cannot know it. */
const DATE_SLOT = /(时间|日期|截止|时段)\s*[：:]\s*[^。！？\n]{0,4}(\d{4}\s*年|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|周[一二三四五六日天])|\b(date|time|deadline)\s*:\s*[^.!?\n]{0,4}(\d{4}-\d{2}-\d{2}|(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2})/i;
const SCHEDULE_HEDGE = /通常|一般|往往|多数|常见|典型|取决于|视情况|\b(typically|usually|often|generally|depends)\b/i;
const CAPABILITY = /(我|athena)(可以|能够?|会|将|正在)(帮你|为你|替你)?[^。！？\n]{0,4}(扫描|监控|拦截|隔离|封禁|查杀|阻断|追踪|定位|修复|删除|清除|自动处理|实时)|\b(i can|i will|i'll|athena (can|will))\b[^.!?\n]{0,12}\b(scan|monitor|block|isolate|quarantine|remove|delete|patch|fix|trace|track)\b/i;
const CAPABILITY_NEG = /(不|无法|不能|没法|不会)[^。！？\n]{0,4}(扫描|监控|拦截|隔离|封禁|查杀|阻断|追踪|定位|修复|删除|清除)|\b(cannot|can't|won't|will not|do not|don't)\b[^.!?\n]{0,8}\b(scan|monitor|block|isolate|quarantine|remove|delete|patch|fix|trace|track)\b/i;

const DIGIT: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };

/** 三十 → 30, 一百二十 → 120, 两 → 2. Digits are parsed as they are. */
export function numberValue(token: string): number | null {
  if (/^\d+(\.\d+)?$/.test(token)) return Number(token);
  let total = 0;
  let section = 0;
  let digit = 0;
  for (const char of token) {
    if (char in DIGIT) digit = DIGIT[char];
    else if (char in UNIT) {
      const unit = UNIT[char];
      if (unit === 10000) {
        total += (section + digit) * unit;
        section = 0;
      } else section += (digit || 1) * unit;
      digit = 0;
    } else return null;
  }
  return total + section + digit;
}

function numbersIn(text: string): number[] {
  return (text.match(COUNT) ?? []).map(numberValue).filter((value): value is number => value !== null);
}

/** A date slot whose date the owner did not give. */
function filledDateSlot(sentence: string, known: string): boolean {
  const slot = sentence.match(DATE_SLOT)?.[0];
  if (!slot) return false;
  const values = numbersIn(slot);
  if (!values.length) return !known.includes(slot.replace(/^.*?[：:]\s*/, ""));
  const allowed = new Set(numbersIn(known));
  return values.some((value) => !allowed.has(value));
}

function splitSentences(line: string): string[] {
  const parts = line.match(/[^。！？!?；;]+[。！？!?；;]*|[。！？!?；;]+/g) ?? [line];
  // English sentences end in ". " — keep the space with the sentence before it, so joining restores it.
  return parts.flatMap((part) => part.split(/(?<=[.!?]\s+)(?=[A-Z0-9"'(])/));
}

/** Why a sentence is not supported, or null when it may stay. */
export function unsupportedClaim(raw: string, context: { said: string; readings: string }): string | null {
  const known = `${context.said}\n${context.readings}`;
  // "2. 检查补丁" — the list number is not a claim.
  const sentence = raw.replace(/^\s*(\d{1,2}[.、)]|[-*•])\s*/, "");
  if (ACTION_DONE.some((rule) => rule.test(sentence)) && !ACTION_NEG.test(sentence)) return "action";
  if (CAPABILITY.test(sentence) && !CAPABILITY_NEG.test(sentence)) return "capability";
  if (OWNER_STATE.some((rule) => rule.test(sentence)) && !HEDGE.test(sentence)) return "state";
  const ids = sentence.match(/CVE-\d{4}-\d{4,}|https?:\/\/[^\s)）」"']+/gi) ?? [];
  if (ids.some((id) => !known.toLowerCase().includes(id.toLowerCase()))) return "identifier";
  if ((SCHEDULE.test(sentence) && !SCHEDULE_HEDGE.test(sentence)) || filledDateSlot(sentence, known)) return "schedule";
  if (ANCHOR.test(sentence) && SECURITY_NOUN.test(sentence) && FACT_VERB.test(sentence) && !NUMBER_HEDGE.test(sentence)) {
    const allowed = new Set(numbersIn(known));
    if (numbersIn(sentence).some((value) => !allowed.has(value))) return "number";
  }
  return null;
}

export type Grounded = { text: string; dropped: number; reasons: string[]; removed: string[] };

/** Remove the unsupported sentences from a vetted reply. Empty text means nothing supported was left. */
export function groundReply(text: string, context: { said: string; readings: string }): Grounded {
  const reasons: string[] = [];
  const removed: string[] = [];
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const kept = splitSentences(line).filter((sentence) => {
      const reason = sentence.trim() ? unsupportedClaim(sentence, context) : null;
      if (reason) {
        reasons.push(reason);
        removed.push(sentence.trim());
      }
      return !reason;
    });
    const joined = kept.join("").trim();
    // A list marker or a heading left alone is not an answer.
    if (joined && !/^[-*•\d.、)\s]+$/.test(joined)) lines.push(joined);
  }
  // A dropped list item must not leave "1. … 3. …" behind.
  let next = 0;
  const renumbered = lines.map((line) => {
    const item = /^(\s*)(\d{1,2})([.、)])(\s*)/.exec(line);
    if (!item) {
      next = 0;
      return line;
    }
    next += 1;
    return `${item[1]}${next}${item[3]}${item[4]}${line.slice(item[0].length)}`;
  });
  return { text: renumbered.join("\n").trim(), dropped: reasons.length, reasons, removed };
}
