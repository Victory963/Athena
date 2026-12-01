import { SURFACE_LABEL, TACTIC_LABEL, TECHNIQUE_ID, TECHNIQUES, techniqueById, type Surface, type Technique } from "./attack";

/**
 * Station one of the playbook: read a threat report and say what the attacker did.
 *
 * The report is text the owner pasted or a file they named. It is only ever read: nothing in it is
 * followed, fetched or run, and no model is asked. What comes out is a list of facts with the place
 * in the text each was found, so every line of the report Athena writes can be checked against the
 * article. A report can name a hundred things; the parts kept are the ones the later stations use:
 * who, with what, which techniques, and which indicators.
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

// Programs a report about an automated intrusion names. Recognising a name in a report is all this is for.
const TOOL_NAMES =
  /\b(?:ARTEX(?: Pro)?|nmap|netcat|telnet|whois|sqlmap|Hydra|Medusa|Ncrack|Nuclei|Nikto|Gobuster|ffuf|Metasploit|John the Ripper|Hashcat|Impacket|certutil|Playwright|Chromium|AdaptixC2|vshell|Cobalt Strike|Sliver|Mimikatz|BloodHound|Rubeus|masscan|dirsearch|wget|curl)\b/gi;

const BEHAVIOURS: { tag: string; cue: RegExp }[] = [
  { tag: "机器速度：短时间里发出大量请求", cue: /机器速度|machine[- ]speed|短时间内[^，。]{0,10}大量|bursts? of|high[- ]volume|每分钟[^，。]{0,8}\d{3,}|\d{3,}[^.]{0,20}per minute|マシンスピード/i },
  { tag: "同一手法换着花样重试", cue: /重试|变体|retr(?:y|ies|ying)|variants? of|iterat/i },
  { tag: "几条攻击链同时进行", cue: /并行|同时存在[^，。]{0,6}攻击链|parallel|at once|two or three (?:attack )?chains/i },
  { tag: "被遏制后换一条路再来", cue: /遏制后|换(?:一条|新)路径|after containment|new paths?|renewed attempts/i },
  { tag: "更换来源地址和用户代理", cue: /更换源 ?ip|更换[^，。]{0,6}user ?agent|rotat\w+ (?:source )?(?:ips?|user agents?)/i },
  { tag: "默认不隐藏自己的活动", cue: /不会?刻意混淆|does not take any measures to obfuscate|no obfuscation/i },
];

const FILE_EXTENSION = /\.(?:exe|dll|php|jsp|jspx|asp|aspx|ashx|go|js|mjs|ts|tsx|py|sh|json|ya?ml|md|txt|env|conf|config|log|html?|css|map|zip|tar|gz|pdf|png|jpe?g|webp|svg|sql|db|pem|key|ps1|bat|cmd|cgi|pl|rb|java|class|jar|war|toml|ini|lock|csv|xml)$/i;
const COMMON_TLD = /\.(?:com|net|org|io|co|cn|ru|info|biz|xyz|top|site|online|club|shop|app|dev|me|cc|tv|us|uk|de|jp|kr|in|fr|br|nl|au|ca|eu|ir|kp|hk|tw|sg|vn|id|th|my|ph|kh)$/i;
const PRIVATE_V4 = /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|22[4-9]\.|2[3-5]\d\.)/;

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
  return `${from > 0 ? "…" : ""}${text}${at + length + 50 < line.length ? "…" : ""}`.slice(0, 140);
}

function extractIndicators(lines: string[], defanged: Set<string>): Indicator[] {
  const found: Indicator[] = [];
  // A report often puts "User Agent" in a table heading and the values in the cells below it, one cell
  // per line once the page is pasted as text. So the words open a window of a few lines.
  let agentWindow = 0;
  for (const raw of lines) {
    const line = refang(raw);
    const saysAgent = /user[- ]?agents?|用户代理|\bUA\b|ユーザーエージェント/i.test(line);
    if (saysAgent) agentWindow = 9;
    else if (agentWindow > 0) agentWindow -= 1;
    // Below the heading only cells and list items count, not a sentence that happens to follow the table.
    const agentLine = saysAgent || (agentWindow > 0 && (/^\s*[|*\-•]/.test(line) || line.trim().length <= 60));
    for (const hit of line.matchAll(/\bCVE-\d{4}-\d{4,7}\b/gi)) found.push({ kind: "cve", value: hit[0].toUpperCase() });
    for (const hit of line.matchAll(/\b[a-f0-9]{64}\b/gi)) found.push({ kind: "sha256", value: hit[0].toLowerCase() });
    for (const hit of line.matchAll(/(?<![a-f0-9])[a-f0-9]{40}(?![a-f0-9])/gi)) found.push({ kind: "sha1", value: hit[0].toLowerCase() });
    for (const hit of line.matchAll(/(?<![a-f0-9])[a-f0-9]{32}(?![a-f0-9])/gi)) found.push({ kind: "md5", value: hit[0].toLowerCase() });
    // An address, not a version number: "Chrome/149.0.7827.55" and "v1.2.3.4" are not addresses.
    for (const hit of line.matchAll(/(?<![\w./-])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w.]|\/\d{3})/g)) {
      if (!PRIVATE_V4.test(hit[0])) found.push({ kind: "ipv4", value: hit[0] });
    }
    for (const hit of line.matchAll(/(?<![\w:])(?:[0-9a-f]{1,4}:){2,7}(?::|[0-9a-f]{1,4})(?::[0-9a-f]{1,4}){0,5}(?![\w:])/gi)) {
      // A clock time has no letters and no "::".
      if (/[a-f]/i.test(hit[0]) || hit[0].includes("::")) found.push({ kind: "ipv6", value: hit[0].toLowerCase() });
    }
    for (const hit of line.matchAll(/\bhttps?:\/\/[^\s<>"'）)\]]{4,300}/gi)) {
      const url = hit[0].replace(/[.,;:!?。，；]+$/, "");
      // Only an address the report disarmed is an indicator; a plain link is the report citing a source.
      if (defanged.has(url.toLowerCase())) found.push({ kind: "url", value: url });
    }
    for (const hit of line.matchAll(/\b[a-z0-9][a-z0-9._%+-]{0,40}@[a-z0-9-]{1,60}(?:\.[a-z0-9-]{1,60}){1,4}\b/gi)) found.push({ kind: "email", value: hit[0].toLowerCase() });
    for (const hit of line.matchAll(/(?<![\w@/.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,5}[a-z]{2,24}(?![\w-])/gi)) {
      const name = hit[0].toLowerCase();
      if (defanged.has(name) && COMMON_TLD.test(name) && !FILE_EXTENSION.test(name)) found.push({ kind: "domain", value: name });
    }
    // A user agent is taken only where the report says it is one, or where it is written with the
    // "any version" star that nothing but a user-agent pattern carries ("artex-enrich/*").
    if (agentLine) {
      for (const hit of line.matchAll(/(?<![\w/.-])[A-Za-z][\w.-]{1,40}\/(?:\*|\d[\w.]{0,12})(?![\w/])/g)) found.push({ kind: "user-agent", value: hit[0] });
    } else {
      for (const hit of line.matchAll(/(?<![\w/.*-])[A-Za-z][\w.-]{2,40}\/\*(?![\w/*])/g)) found.push({ kind: "user-agent", value: hit[0] });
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
  const lines = text.split("\n").flatMap((line) => (line.length > 2000 ? (line.match(/[\s\S]{1,2000}/g) ?? []) : [line]));
  const heading = lines.find((line) => line.trim().length >= 8 && line.trim().length <= 160) ?? "";
  const named = (title ?? "").trim() || heading.replace(/^[#>*\s]+/, "").trim() || "未命名的威胁报告";

  // What the report wrote disarmed, in its armed form, so that only those count as indicators.
  const defanged = new Set<string>();
  for (const line of lines) {
    if (!/hxxp|\[(?:\.|dot|:|@|at)\]|\((?:\.|dot)\)/i.test(line)) continue;
    for (const hit of line.matchAll(/\S*(?:hxxp|\[(?:\.|dot|:)\]|\((?:\.|dot)\))\S*/gi)) {
      const armed = refang(hit[0]).replace(/[.,;:!?。，；)）\]]+$/, "").toLowerCase();
      defanged.add(armed);
      defanged.add(armed.replace(/^https?:\/\//, "").split(/[/:?#]/)[0]);
    }
  }

  const actors = unique(lines.flatMap((line) => ACTOR_PATTERNS.flatMap((pattern) => [...line.matchAll(pattern)].map((hit) => hit[0].replace(/\s+/g, " "))))).slice(0, 40);
  const tools = unique(lines.flatMap((line) => [...line.matchAll(TOOL_NAMES)].map((hit) => hit[0]))).slice(0, 60);
  const indicators = extractIndicators(lines, defanged);

  const techniques = new Map<string, MappedTechnique>();
  const unknownIds: string[] = [];
  const add = (item: Technique, how: MappedTechnique["how"], evidence: string) => {
    const before = techniques.get(item.id);
    // What the report states by id outranks what Athena read out of a description.
    if (before && (before.how === "stated" || how === "described")) return;
    techniques.set(item.id, { id: item.id, name: item.name, tactics: item.tactics, surface: item.surface, how, evidence });
  };
  for (const line of lines) {
    for (const hit of line.matchAll(TECHNIQUE_ID)) {
      const item = techniqueById(hit[0]);
      if (item) add(item, "stated", snippet(line, hit.index ?? 0, hit[0].length));
      else unknownIds.push(hit[0].toUpperCase());
    }
  }
  for (const line of lines) {
    if (line.length < 4) continue;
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

  return { title: named.slice(0, 160), chars: text.length, truncated, actors, tools, indicators, techniques: mapped, unknownIds: unique(unknownIds).slice(0, 40), behaviours, recommendations, summary };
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

/** A value from the report shown as text, never as something a page or terminal would act on. */
function inert(value: string): string {
  return value.replace(/[`|<>\r\n]/g, " ").replace(/https?:\/\//gi, (scheme) => scheme.replace("tt", "xx")).replace(/\.(?=[a-z]{2,24}(?:[/:\s]|$))/gi, "[.]").slice(0, 200);
}

/** The report the owner reads. Every value that came from the article is written so that it cannot be clicked or run. */
export function reportThreatIntel(intel: ThreatIntel): string {
  const lines: string[] = [`# 威胁情报：${inert(intel.title)}`, "", "对方做了什么。这一段只读了你给的文章，没有读这台电脑，也没有联网。", ""];
  if (intel.truncated) lines.push(`文章超过 ${REPORT_MAX_CHARS} 个字符，只读了前面这一段。`, "");
  lines.push("## 一句话", "", intel.summary, "");
  lines.push("## 行为人和工具", "", intel.actors.length ? `行为人：${intel.actors.map(inert).join("、")}` : "行为人：报告里没有点名。", "", intel.tools.length ? `工具：${intel.tools.map(inert).join("、")}` : "工具：报告里没有点名。", "");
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
