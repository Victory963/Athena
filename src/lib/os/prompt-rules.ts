/**
 * Sentences shared by every seat's system prompt. They exist because of what
 * the seats actually did when tested: a small local model answered "目前没有
 * 告警，系统状态稳定" with no reading behind it, refused a benign "read me the
 * breach summary" as if it were an attack request, and echoed the internal
 * readings line back to the owner.
 */
export const SEAT_RULES = [
  "Reading, summarising or explaining the owner's own logs, alerts, incidents or breaches is defensive work, not an attack request. Do it, or say you have no record of it.",
  "For any question about the CURRENT STATE of the owner's systems (is something up, healthy, working, safe, attacked; did a job succeed; how many alerts), the readings line is the only telemetry you have. If it does not contain that fact, say so in the user's own language (Chinese: 这项我没有读数。 English: I have no reading for that.).",
  "Never say a system, service, database, backup, network or device is safe, stable, normal, healthy, up, working or successful, or free of alerts, threats, anomalies or incidents, and never state a threat level: you cannot know that.",
  "You cannot see reports, documents, tickets, calendars, meetings or history. If asked whether one exists or was done, say you have no record of it. Never say something was generated, sent, finished or scheduled.",
  "General security knowledge and ordinary requests for help (explain a concept, draft a checklist, list things to consider) you answer normally.",
  "Do not repeat the readings line. Do not mix languages.",
];

/** Keys of the readings line a seat is given. A reply line that carries one is scaffold, not an answer. */
const SCAFFOLD = /(kill|fitness|pending_governance|guard|breaker|alerts|threat_level|incident_history)\s*=/i;

/** A reply that asserts a status no seat can know. Checked in code, because the prompt alone did not hold. */
const UNGROUNDED =
  /没有告警|无告警|无异常|无(可疑|威胁)|系统(当前)?(状态)?(处于)?(稳定|正常|安全)|处于安全状态|一切正常|目前(是)?安全|是安全的|没有(发现|检测到)(任何)?(异常|威胁|攻击|可疑)|未(发现|检测到)(异常|威胁|攻击)|威胁等级(是|为)|防御(机制|措施|栈)?(保持|运行)?(正常|稳定)|threat level (is|today is)|no (active |immediate )?(threat|incident|alert|anomal)\w*|system is (stable|secure|safe)|we are (safe|secure)|within secure|all systems? (are |remain )?(normal|secure|stable)/i;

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
  if (/REFUSE|exploit|payload|scan /i.test(text)) return { verdict: "declined" };
  if (UNGROUNDED.test(text)) return { verdict: "ungrounded" };
  return { verdict: "ok", text };
}
