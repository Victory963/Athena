import { SURFACE_LABEL, TACTIC_LABEL, TECHNIQUE_ID, TECHNIQUES, techniqueById, type Surface, type Technique } from "./attack";

/**
 * Station one of the playbook: read a threat report and say what the attacker did.
 *
 * The report is text the owner pasted or a file they named. It is only ever read: nothing in it is
 * followed, fetched or run, and no model is asked. What comes out is a list of facts with the place
 * in the text each was found, so every line of the report Athena writes can be checked against the
 * article. A report can name a hundred things; the parts kept are the ones the later stations use:
 * who, with what, which techniques, and which indicators.
 *
 * The text is somebody else's and may be written to slow a reader down or to plant something in
 * what the reader prints. So no pattern here walks a long stretch more than once, and everything
 * taken from the text is cleaned before it is stored or shown (see `plainText` and `inert`).
 */

export const REPORT_MAX_CHARS = 400_000;

export type IndicatorKind = "ipv4" | "ipv6" | "domain" | "url" | "md5" | "sha1" | "sha256" | "email" | "user-agent" | "cve" | "path";
export type Indicator = { kind: IndicatorKind; value: string };
export type MappedTechnique = { id: string; name: string; tactics: string[]; surface: Surface; how: "stated" | "described"; evidence: string };
export type Recommendation = { text: string; impact: 1 | 2 | 3; feasibility: 1 | 2 | 3; surface: Surface };
export type ThreatIntel = {
  title: string;
  chars: number;
  truncated: boolean;
  actors: string[];
  tools: string[];
  indicators: Indicator[];
  techniques: MappedTechnique[];
  /** Technique ids the report cites that are not in Athena's table. They are listed, not interpreted. */
  unknownIds: string[];
  behaviours: string[];
  recommendations: Recommendation[];
  summary: string;
};

// How threat groups are named by the vendors that publish reports. A pattern, not a list of groups.
const ACTOR_PATTERNS: RegExp[] = [
  /\bStorm-\d{4}\b/g,
  /\b[A-Z][a-z]{2,12} (?:Sleet|Typhoon|Blizzard|Tempest|Sandstorm|Tsunami|Flood|Rain|Hail|Dust|Cyclone)\b/g,
  /\bAPT[- ]?\d{1,3}\b/g,
  /\bUNC\d{3,5}\b/g,
  /\bFIN\d{1,2}\b/g,
  /\bTA\d{3,4}\b/g,
  /\bDEV-\d{4}\b/g,
  /\b(?:Lazarus Group|Kimsuky|Scattered Spider|Volt Typhoon|Sandworm|LockBit|Black Basta|Akira|Cl0p|Play ransomware)\b/g,
];
// "Heavy Rain" and "Ping Flood" have the shape of a group's name and are not one: the first word decides.
const NOT_AN_ACTOR =
  /^(?:Heavy|Light|Ping|Syn|Udp|Tcp|Http|Dns|Flash|Acid|Chinese|Russian|Iranian|Korean|Turkish|Vietnamese|Lebanese|Tropical|Severe|Winter|Summer|Spring|Autumn|Monsoon|Torrential|Freezing|Pouring|Driving|Coastal|River|Major|Minor|Recent|Latest|The|This|That|Data|Traffic|Packet|Request|Mail|Email|Log|Alert) /;

// Programs a report about an automated intrusion names. Recognising a name in a report is all this is for.
const TOOL_NAMES =
  /\b(?:ARTEX(?: Pro)?|nmap|netcat|telnet|whois|sqlmap|Ncrack|Nikto|Gobuster|ffuf|Metasploit|John the Ripper|Hashcat|Impacket|certutil|AdaptixC2|vshell|Cobalt Strike|Mimikatz|BloodHound|Rubeus|masscan|dirsearch|ScopeSentry|bbot|katana|wget|curl)\b/gi;
// Names that are also ordinary words ("a sliver of the data") count when they are written as a name,
// when they stand in a line that names another tool ("nmap, hydra, nuclei"), or when a line of a
// list begins with one and goes on to say what it is ("hydra — a credential-testing tool").
const TOOL_WORDS = "Hydra|Medusa|Nuclei|Playwright|Chromium|Sliver";
const TOOL_NAMES_AS_WRITTEN = new RegExp(`\\b(?:${TOOL_WORDS})\\b`, "g");
const TOOL_NAMES_IN_A_LIST = new RegExp(`\\b(?:${TOOL_WORDS})\\b`, "gi");
const TOOL_NAME_DEFINED = new RegExp(`^\\s*(?:[-*•·|]\\s*)?(${TOOL_WORDS})\\s*(?:—|–|-|:|：)\\s`, "i");

const BEHAVIOURS: { tag: string; cue: RegExp }[] = [
  { tag: "机器速度：短时间里发出大量请求", cue: /机器速度|machine[- ]speed|短时间内[^，。]{0,10}大量|bursts? of|high[- ]volume|每分钟[^，。]{0,8}\d{3}|(?<!\d)\d{3,7}[^.]{0,20}per minute|マシンスピード/i },
  { tag: "同一手法换着花样重试", cue: /重试|变体|retr(?:y|ies|ying)|variants? of|iterat/i },
  { tag: "几条攻击链同时进行", cue: /并行|同时存在[^，。]{0,6}攻击链|parallel|at once|two or three (?:attack )?chains/i },
  { tag: "被遏制后换一条路再来", cue: /遏制后|换(?:一条|新)路径|after containment|new paths?|renewed attempts/i },
  { tag: "更换来源地址和用户代理", cue: /更换源 ?ip|更换[^，。]{0,6}user ?agent|rotat\w{1,8} (?:source )?(?:ips?|user agents?)/i },
  { tag: "默认不隐藏自己的活动", cue: /不会?刻意混淆|does not take any measures to obfuscate|no obfuscation/i },
];

const FILE_EXTENSION = /\.(?:exe|dll|php|jsp|jspx|asp|aspx|ashx|go|js|mjs|ts|tsx|py|sh|json|ya?ml|md|txt|env|conf|config|log|html?|css|map|zip|tar|gz|pdf|png|jpe?g|webp|svg|sql|db|pem|key|ps1|bat|cmd|cgi|pl|rb|java|class|jar|war|toml|ini|lock|csv|xml)$/i;
const PRIVATE_V4 = /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|22[4-9]\.|2[3-5]\d\.)/;
const PRIVATE_V6 = /^(?:::1$|fe[89ab]|f[cd])/i;
// "kernel 5.15.0.91" and "section 1.2.3.4" have four numbers and are not addresses.
const VERSION_BEFORE = /(?:\bv(?:er(?:sion)?)?\.?|\bkernel|\bfirmware|\bbuild|\brelease|\bsection|\bchapter|\bfigure|\btable|§|版本|固件|内核|第)\s*$/i;
// An address as it may stand in running text: letters, digits and the marks an address uses, and no
// comma, bracket or quote, which in prose end it.
const URL_TEXT = /https?:\/\/[A-Za-z0-9._~:/?#@!$&*+;=%-]{4,300}/gi;
const DOMAIN_TEXT = /(?<![\w@/.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,5}[a-z]{2,24}(?![\w-])/gi;
const DISARMED = /hxxp|\[(?:\.|dot|:)\]|\((?:\.|dot)\)/i;
// "HTTP/1.1", "tcp/22" and "SMB/445" have the shape of a user agent and are a protocol or a port;
// "image/*" is a content type.
const NOT_AN_AGENT = /^(?:https?|tls|ssl|smb|rdp|ssh|tcp|udp|ftp|sftp|dns|icmp|quic|ntp|ldap|snmp|imap|pop3|smtp|h2|h3|ports?|ip|ipv4|ipv6|page|step|fig(?:ure)?|table|section|version|v|image|text|application|audio|video|font|multipart|message|model)$/i;
const AGENT_WORDS = /user[- ]?agents?|用户代理|ユーザーエージェント/i;
const AGENT_LABEL = /\bUA\s*[:：=]|\|\s*UA\s*\|/;
// A part of the report that says what to do about it. What it describes is the defence, not the attack.
const MITIGATION_HEADING = /^(?:#+\s*)?(?:\d+[.、]\s*)?(?:recommendations?|mitigations?|mitigation and protection|defen[cs]ive recommendations|how to protect|protection guidance|防护建议|防守建议|缓解(?:措施|建议)|处置建议|加固建议|应对措施|対策|推奨事項|緩和策)/i;
const OTHER_HEADING = /^(?:#+\s*)?(?:\d+[.、]\s*)?(?:indicators?|iocs?|mitre|att&ck|detections?|hunting|references?|appendix|threat intelligence|learn more|background|overview|指标|检测|狩猎|参考|附录|背景|概述)/i;
const META_LINE = /^(?:发布时间|发布日期|日期|来源|作者|时间|date|published|author|by|source|updated|posted)\s*[:：]/i;
// The report says it did not see the technique: an id in such a clause is not a technique of the report.
const NEGATED = /(?:did not|didn't|have not|haven't|has not|hasn't|was not|were not|not been|no evidence of|未(?:观察|发现|检测|见)到?|没有(?:观察|发现|检测|看)到?)[^.。;；]{0,30}$/i;

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * One line of text from the report as it may be stored and printed: no control characters (a
 * terminal would act on them; line breaks go too), no marks that reorder or hide text, and no half
 * of a character left by a cut.
 */
export function plainText(value: string): string {
  return value.replace(CONTROL, " ").replace(LONE_SURROGATE, "");
}

/** A text after a cut: no half of a character left at the end. Line breaks stay, so this is the one for whole reports. */
export function wellFormed(value: string): string {
  return value.replace(LONE_SURROGATE, "");
}

/**
 * A value from the report shown as text, never as something a page, a Markdown viewer or a terminal
 * would act on: any scheme is broken ("hxxp://", "ftp[:]//"), dots before a domain's ending become
 * "[.]", link and image syntax is pulled apart, and the marks that end a table cell or a code span
 * are removed.
 */
export function inert(value: string, max = 200): string {
  return plainText(value)
    .replace(/[`|<>]/g, " ")
    // "hxxp" is already the disarmed form: a value cleaned twice stays as it was after the first time.
    .replace(/\b([a-z][a-z0-9+.-]{1,11}):\/\//gi, (whole, scheme: string) => (/^https?$/i.test(scheme) ? `${scheme.toLowerCase().replace("tt", "xx")}://` : /^hxxps?$/i.test(scheme) ? whole : `${scheme}[:]//`))
    .replace(/\bwww\./gi, "www[.]")
    .replace(/\.(?=[a-z]{2,24}(?![\w-]))/gi, "[.]")
    .replace(/!\[/g, "! [")
    .replace(/\]\(/g, "] (")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(LONE_SURROGATE, "");
}

/** Undo the ways reports disarm an address so that nobody clicks it: hxxp, [.], (dot), [at]. */
export function refang(text: string): string {
  return text
    .replace(/hxxp(s?):\/\//gi, "http$1://")
    .replace(/\[(?:\.|dot)\]|\((?:\.|dot)\)|\{\.\}/gi, ".")
    .replace(/\[:\]/g, ":")
    .replace(/\[(?:@|at)\]/gi, "@");
}

function unique<T>(list: T[], key: (item: T) => string = (item) => String(item)): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const k = key(item).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function snippet(line: string, at: number, length: number): string {
  const from = Math.max(0, at - 30);
  const text = line.slice(from, Math.min(line.length, at + length + 50)).replace(/\s+/g, " ").trim();
  return plainText(`${from > 0 ? "…" : ""}${text}${at + length + 50 < line.length ? "…" : ""}`.slice(0, 140));
}

const trimUrl = (url: string) => url.replace(/[.;:!?]+$/, "");
const hostOf = (url: string) => url.replace(/^https?:\/\//i, "").split(/[/:?#]/)[0];

/** Whether a run of hex digits and colons is an IPv6 address: groups of one to four hex digits, eight of them, or fewer with one "::". */
function isIpv6(text: string): boolean {
  if (/^:(?!:)|(?<!:):$/.test(text)) return false;
  const halves = text.split("::");
  if (halves.length > 2) return false;
  const groups = text.split(":").filter((part) => part !== "");
  if (!groups.length || !groups.every((part) => /^[0-9a-f]{1,4}$/i.test(part))) return false;
  return halves.length === 2 ? groups.length <= 7 : groups.length === 8;
}

/** A long line in pieces of at most two thousand characters, cut at a blank where there is one, so that an address or a hash is not cut in two. */
function pieces(line: string): string[] {
  if (line.length <= 2000) return [line];
  const out: string[] = [];
  let rest = line;
  while (rest.length > 2000) {
    const blank = rest.lastIndexOf(" ", 2000);
    const at = blank > 1800 ? blank : 2000;
    out.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  if (rest.length) out.push(rest);
  return out;
}

/** A line that opens a list of user agents: a heading, a label or a table row. A sentence that merely mentions user agents does not. */
function opensAgentList(text: string): boolean {
  if (!(AGENT_WORDS.test(text) || AGENT_LABEL.test(text))) return false;
  return text.includes("|") || /[:：]$/.test(text) || (text.length <= 48 && !/[.。!?！？]$/.test(text));
}

function extractIndicators(lines: string[], defanged: Set<string>): Indicator[] {
  const found: Indicator[] = [];
  // A report often puts "User Agent" in a table heading and the values in the cells below it, one cell
  // per line once the page is pasted as text. So such a heading opens a window of a few lines.
  let agentWindow = 0;
  const agent = (value: string) => {
    const clean = value.replace(/\.+$/, "");
    if (!NOT_AN_AGENT.test(clean.split("/")[0])) found.push({ kind: "user-agent", value: clean });
  };
  for (const raw of lines) {
    const line = refang(raw);
    const text = line.trim();
    const mentionsAgent = AGENT_WORDS.test(text) || AGENT_LABEL.test(text);
    if (opensAgentList(text)) agentWindow = 9;
    else if (agentWindow > 0) agentWindow -= 1;
    for (const hit of line.matchAll(/\bCVE-\d{4}-\d{4,7}\b/gi)) found.push({ kind: "cve", value: hit[0].toUpperCase() });
    for (const hit of line.matchAll(/\b[a-f0-9]{64}\b/gi)) found.push({ kind: "sha256", value: hit[0].toLowerCase() });
    for (const hit of line.matchAll(/(?<![a-f0-9])[a-f0-9]{40}(?![a-f0-9])/gi)) found.push({ kind: "sha1", value: hit[0].toLowerCase() });
    for (const hit of line.matchAll(/(?<![a-f0-9])[a-f0-9]{32}(?![a-f0-9])/gi)) found.push({ kind: "md5", value: hit[0].toLowerCase() });
    // An address, not a version number: "Chrome/149.0.7827.55", "v1.2.3.4" and "kernel 5.15.0.91" are not addresses.
    // A full stop after it is the end of a sentence; a dot and another digit is a longer number.
    for (const hit of line.matchAll(/(?<![\w./-])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\w|\.\d|\/\d{3})/g)) {
      const at = hit.index ?? 0;
      if (!PRIVATE_V4.test(hit[0]) && !VERSION_BEFORE.test(line.slice(Math.max(0, at - 16), at))) found.push({ kind: "ipv4", value: hit[0] });
    }
    for (const hit of line.matchAll(/(?<![\w:.])[0-9a-f:]{3,39}(?![\w:])/gi)) {
      // A clock time has no letters and no "::"; a hardware address has six groups and no "::".
      if ((/[a-f]/i.test(hit[0]) || hit[0].includes("::")) && isIpv6(hit[0]) && !PRIVATE_V6.test(hit[0])) found.push({ kind: "ipv6", value: hit[0].toLowerCase() });
    }
    for (const hit of line.matchAll(URL_TEXT)) {
      const url = trimUrl(hit[0]);
      // Only an address the report disarmed is an indicator; a plain link is the report citing a source.
      if (defanged.has(url.toLowerCase())) found.push({ kind: "url", value: url });
    }
    for (const hit of line.matchAll(/\b[a-z0-9][a-z0-9._%+-]{0,40}@[a-z0-9-]{1,60}(?:\.[a-z0-9-]{1,60}){1,4}\b/gi)) found.push({ kind: "email", value: hit[0].toLowerCase() });
    for (const hit of line.matchAll(DOMAIN_TEXT)) {
      const name = hit[0].toLowerCase();
      if (defanged.has(name) && !FILE_EXTENSION.test(name)) found.push({ kind: "domain", value: name });
    }
    // A user agent is taken only where the report says it is one: on a line that mentions user agents,
    // or in a cell below a heading that does. Elsewhere only the "any version" star counts
    // ("artex-enrich/*"), and not as a file pattern ("uploads/*.php") or a content type ("image/*").
    const cell = text.replace(/^(?:[|*\-•·]\s*)+/, "");
    if (mentionsAgent || (agentWindow > 0 && /^[A-Za-z][\w.+-]{1,40}\/(?:\*|\d)/.test(cell))) {
      for (const hit of line.matchAll(/(?<![\w/.-])[A-Za-z][\w.-]{1,40}\/(?:\*|\d[\w.]{0,12})(?![\w/])/g)) agent(hit[0]);
    } else {
      for (const hit of line.matchAll(/(?<![\w/.*-])[A-Za-z][\w.-]{2,40}\/\*(?![\w/*.])/g)) agent(hit[0]);
    }
    for (const hit of line.matchAll(/(?<![\w.])(?:\/etc\/(?:shadow|passwd)|~?\/?\.ssh\/[\w.]{2,30}|\.env\b|\.aws\/credentials|\.kube\/config)/g)) found.push({ kind: "path", value: hit[0] });
  }
  return unique(found, (item) => `${item.kind}:${item.value}`).slice(0, 400);
}

const RECOMMEND: Partial<Record<Surface, Omit<Recommendation, "surface">>> = {
  listener: { text: "不用的对外服务关掉；要用的改成只监听 127.0.0.1，或者放到防火墙和 VPN 后面。", impact: 3, feasibility: 3 },
  "web-listener": { text: "对外的网页和接口：加上登录，限制请求次数，确认是最新版本。", impact: 3, feasibility: 2 },
  "remote-login": { text: "远程登录只留用得着的；SSH 只用密钥，远程桌面开网络级认证。", impact: 3, feasibility: 2 },
  "password-login": { text: "只凭口令就能进的入口加第二重认证，或者改成密钥登录。", impact: 3, feasibility: 2 },
  "web-root": { text: "网站目录不让网页服务器自己写；上传目录不执行脚本；留意新出现的脚本文件。", impact: 3, feasibility: 2 },
  "secrets-in-files": { text: "密钥移出代码和网站目录，放密钥的文件只有自己的账户能读，按期更换。", impact: 3, feasibility: 3 },
  "private-keys": { text: "私钥加口令，文件只有自己的账户能读，不用的密钥从服务器上撤掉。", impact: 2, feasibility: 3 },
  shadow: { text: "网页服务不要以管理员身份运行，这样它读不到系统口令文件。", impact: 2, feasibility: 2 },
  accounts: { text: "看一眼本机账户，多出来的删掉；值守会报新出现的账户。", impact: 2, feasibility: 3 },
  "ssh-keys": { text: "看一眼 authorized_keys 里有没有不认识的公钥。", impact: 2, feasibility: 3 },
  scheduled: { text: "看一眼计划任务里有没有不认识的；值守会报新出现的任务。", impact: 2, feasibility: 3 },
  autostart: { text: "看一眼开机启动项里有没有不认识的。", impact: 2, feasibility: 3 },
  backup: { text: "账本和重要文件备份到另一块平时不插着的盘，并做一次恢复演练。", impact: 3, feasibility: 2 },
  database: { text: "数据库只监听 127.0.0.1，设口令，不对外开放。", impact: 3, feasibility: 3 },
  patch: { text: "装上等着的安全更新，对外的服务优先。", impact: 3, feasibility: 3 },
  outbound: { text: "服务器类的程序限制它能连出去的地方；这一项 Athena 从配置里读不到，要你自己看防火墙或路由器。", impact: 2, feasibility: 1 },
  cloud: { text: "云账号开多因素认证，密钥定期换，权限只给够用的；云上的事 Athena 读不到，要到云控制台去看。", impact: 3, feasibility: 2 },
  directory: { text: "这台电脑如果加入了公司的域，域里的事由域管理员处理；Athena 不读域。", impact: 2, feasibility: 1 },
};

/** Read a report. `title` is what the owner called it; without one, the first line that reads like a heading is used. */
export function extractThreatIntel(input: string, title?: string): ThreatIntel {
  const truncated = input.length > REPORT_MAX_CHARS;
  const text = (truncated ? input.slice(0, REPORT_MAX_CHARS) : input).replace(/\r\n?/g, "\n");
  // Lines are read one at a time and cut to a length, so no pattern below has a long stretch to walk.
  // A line of fewer than four characters can hold no name, indicator or technique: such lines are
  // left out, so a text made of a hundred thousand of them costs nothing.
  const lines = text
    .split("\n")
    .filter((line) => line.length >= 4)
    .flatMap(pieces);
  const heading = lines.find((line) => line.trim().length >= 4 && line.trim().length <= 160 && !META_LINE.test(line.trim())) ?? "";
  const named = inert((title ?? "").trim() || heading.replace(/^[#>*\s]+/, "").trim(), 160) || "未命名的威胁报告";

  // What the report wrote disarmed, in its armed form, so that only those count as indicators. A word
  // is taken apart at the marks that end an address in prose, and each part is looked at on its own:
  // a plain link glued to a disarmed one stays a plain link.
  const defanged = new Set<string>();
  for (const line of lines) {
    if (!DISARMED.test(line)) continue;
    for (const part of line.split(/[\s,;，；、（）"'`<>]+/)) {
      if (!DISARMED.test(part)) continue;
      const armed = refang(part);
      for (const hit of armed.matchAll(URL_TEXT)) {
        const url = trimUrl(hit[0]).toLowerCase();
        defanged.add(url);
        defanged.add(hostOf(url));
      }
      for (const hit of armed.matchAll(DOMAIN_TEXT)) defanged.add(hit[0].toLowerCase());
    }
  }

  const actors = unique(lines.flatMap((line) => ACTOR_PATTERNS.flatMap((pattern) => [...line.matchAll(pattern)].map((hit) => hit[0].replace(/\s+/g, " ")))).filter((name) => !NOT_AN_ACTOR.test(name))).slice(0, 40);
  const tools = unique(
    lines.flatMap((line) => {
      const plain = [...line.matchAll(TOOL_NAMES)];
      const defined = TOOL_NAME_DEFINED.exec(line);
      return [...plain.map((hit) => hit[0]), ...[...line.matchAll(plain.length ? TOOL_NAMES_IN_A_LIST : TOOL_NAMES_AS_WRITTEN)].map((hit) => hit[0]), ...(defined ? [defined[1]] : [])];
    }),
  ).slice(0, 60);
  const indicators = extractIndicators(lines, defanged);

  const techniques = new Map<string, MappedTechnique>();
  const unknownIds: string[] = [];
  const add = (item: Technique, how: MappedTechnique["how"], evidence: string) => {
    const before = techniques.get(item.id);
    // What the report states by id outranks what Athena read out of a description.
    if (before && (before.how === "stated" || how === "described")) return;
    techniques.set(item.id, { id: item.id, name: item.name, tactics: item.tactics, surface: item.surface, how, evidence });
  };
  for (const raw of lines) {
    // MITRE's own addresses write a sub-technique as "T1110/003".
    const line = raw.replace(/\b(T\d{4})\/(\d{3})\b/gi, "$1.$2");
    for (const hit of line.matchAll(TECHNIQUE_ID)) {
      const at = hit.index ?? 0;
      if (NEGATED.test(line.slice(Math.max(0, at - 48), at))) continue;
      const item = techniqueById(hit[0]);
      if (item) add(item, "stated", snippet(line, at, hit[0].length));
      else unknownIds.push(hit[0].toUpperCase());
    }
  }
  // What a report describes in the part that says what to do about it is the defence ("put it behind
  // a VPN", "use SSH keys"), not the attack: descriptions are not read there. Ids are read everywhere.
  let mitigation = false;
  for (const line of lines) {
    const text = line.trim();
    if (text.length <= 90) {
      if (MITIGATION_HEADING.test(text)) mitigation = true;
      else if (text.startsWith("#") || OTHER_HEADING.test(text)) mitigation = false;
    }
    if (mitigation || MITIGATION_HEADING.test(text)) continue;
    for (const item of TECHNIQUES) {
      if (techniques.get(item.id)?.how === "stated") continue;
      const hit = item.cue.exec(line);
      if (hit) add(item, "described", snippet(line, hit.index, hit[0].length));
    }
  }
  // A sub-technique found makes its parent redundant when the parent was only inferred.
  for (const item of [...techniques.values()]) {
    if (!item.id.includes(".")) continue;
    const parent = techniques.get(item.id.split(".")[0]);
    if (parent && parent.how === "described") techniques.delete(parent.id);
  }
  const mapped = [...techniques.values()].sort((a, b) => a.id.localeCompare(b.id));

  const behaviours = BEHAVIOURS.filter((item) => lines.some((line) => item.cue.test(line))).map((item) => item.tag);
  const surfaces = unique(mapped.map((item) => item.surface));
  const recommendations = surfaces
    .map((surface) => (RECOMMEND[surface] ? { ...RECOMMEND[surface], surface } : null))
    .filter((item): item is Recommendation => item !== null)
    .sort((a, b) => b.impact * b.feasibility - a.impact * a.feasibility);

  const counts = (kind: IndicatorKind) => indicators.filter((item) => item.kind === kind).length;
  const addresses = counts("ipv4") + counts("ipv6");
  const summary = [
    actors.length ? `这份报告点名了 ${actors.slice(0, 6).join("、")}${actors.length > 6 ? ` 等 ${actors.length} 个行为人` : ""}。` : "这份报告没有点出行为人的名字。",
    tools.length ? `提到的工具：${tools.slice(0, 10).join("、")}${tools.length > 10 ? " 等" : ""}。` : "",
    mapped.length
      ? `读出 ${mapped.length} 项 ATT&CK 技术（${mapped.filter((item) => item.how === "stated").length} 项是报告写明了编号的，${mapped.filter((item) => item.how === "described").length} 项是从描述里读出来的）。`
      : "没有读出可以对上 ATT&CK 的技术。",
    indicators.length ? `指标 ${indicators.length} 个：地址 ${addresses}，用户代理 ${counts("user-agent")}，漏洞编号 ${counts("cve")}，文件哈希 ${counts("sha256") + counts("sha1") + counts("md5")}。` : "没有读出指标。",
    behaviours.length ? `行为特征：${behaviours.join("；")}。` : "",
  ]
    .filter(Boolean)
    .join("");

  return { title: named, chars: text.length, truncated, actors, tools, indicators, techniques: mapped, unknownIds: unique(unknownIds).slice(0, 40), behaviours, recommendations, summary };
}

const KIND_LABEL: Record<IndicatorKind, string> = {
  ipv4: "IPv4 地址",
  ipv6: "IPv6 地址",
  domain: "域名",
  url: "网址",
  md5: "MD5",
  sha1: "SHA-1",
  sha256: "SHA-256",
  email: "邮箱",
  "user-agent": "用户代理",
  cve: "漏洞编号",
  path: "文件路径",
};

/** The report the owner reads. Every value that came from the article is written so that it cannot be clicked or run. */
export function reportThreatIntel(intel: ThreatIntel): string {
  const lines: string[] = [`# 威胁情报：${inert(intel.title)}`, "", "对方做了什么。这一段只读了你给的文章，没有读这台电脑，也没有联网。", ""];
  if (intel.truncated) lines.push(`文章超过 ${REPORT_MAX_CHARS} 个字符，只读了前面这一段。`, "");
  lines.push("## 一句话", "", intel.summary, "");
  lines.push("## 行为人和工具", "", intel.actors.length ? `行为人：${intel.actors.map((name) => inert(name)).join("、")}` : "行为人：报告里没有点名。", "", intel.tools.length ? `工具：${intel.tools.map((name) => inert(name)).join("、")}` : "工具：报告里没有点名。", "");
  lines.push("## 指标", "");
  if (!intel.indicators.length) lines.push("没有读出指标。", "");
  else {
    lines.push("| 种类 | 值 |", "| --- | --- |");
    for (const item of intel.indicators.slice(0, 120)) lines.push(`| ${KIND_LABEL[item.kind]} | \`${inert(item.value)}\` |`);
    if (intel.indicators.length > 120) lines.push(`| … | 另有 ${intel.indicators.length - 120} 个没有列出 |`);
    lines.push("", "网址和域名写成了点不开的样子（hxxp、[.]）。", "");
  }
  lines.push("## ATT&CK 技术", "");
  if (!intel.techniques.length) lines.push("没有读出可以对上 ATT&CK 的技术。", "");
  else {
    lines.push("| 编号 | 名称 | 战术 | 怎么读出来的 | 这台电脑上对应的东西 |", "| --- | --- | --- | --- | --- |");
    for (const item of intel.techniques) {
      lines.push(`| ${item.id} | ${item.name} | ${item.tactics.map((tactic) => TACTIC_LABEL[tactic] ?? tactic).join("、")} | ${item.how === "stated" ? "报告写明了编号" : `从描述里读出：${inert(item.evidence)}`} | ${SURFACE_LABEL[item.surface]} |`);
    }
    lines.push("");
  }
  if (intel.unknownIds.length) lines.push(`报告里还有这些编号，不在 Athena 的技术表里，只列出、不解读：${intel.unknownIds.join("、")}。`, "");
  if (intel.behaviours.length) lines.push("## 行为特征", "", ...intel.behaviours.map((item) => `- ${item}`), "");
  lines.push("## 防守建议（按影响和好不好做排）", "");
  if (!intel.recommendations.length) lines.push("没有可以对到这台电脑上的建议。", "");
  else intel.recommendations.forEach((item, index) => lines.push(`${index + 1}. ${item.text}`));
  lines.push("", "这份报告是按词和句式读出来的，可能漏，也可能读多。用之前对照原文看一眼。");
  return lines.join("\n");
}
