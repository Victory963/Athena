import { ACTUATOR_LABEL, CLOSED_ACTUATORS, planMtd, type ActuatorId, type PolicyClass } from "./constitution";
import { moduleBySlug } from "./catalog";
import { isQuestionOnly } from "./triage";

/**
 * Read-only adversary profile: ARTEX, global edition (public repository
 * jiwoochris/artex-global; Go module path github.com/Autumn-27/artex, which
 * is not a reachable repository). Derived from a REA reverse-engineering pass over the
 * shipped archive `Athena Bot-global-main.zip`
 * (sha256 6eeb78bf8e10fe88baaae38f468ac5ef8e5a3bfbd4527fdb2d6ce2190edf98ec,
 * inspect_artifact ev_6675ab14…, 0 integrity contradictions; web graph
 * ev_34c816b4…). ARTEX is an autonomous OFFENSIVE pentest multi-agent
 * framework — the adversary Athena defends against, not a capability Athena
 * takes on.
 *
 * This module imports nothing offensive. It only lets the owner's own
 * observations of ARTEX map to one of the fifteen signed actuators (or the
 * governance gate). It adds no sixteenth actuator, runs no scan, spawns no
 * process, and makes no network call. Recognition is separate from actuation:
 * a matched move still passes through reviewCall like every other move.
 */

export type AdversaryView = "target" | "forensic";

export type ArtexFingerprint = {
  id: string;
  view: AdversaryView; // target = seen in traffic aimed at you; forensic = seen on a host where ARTEX ran
  tell: string; // the observable
  source: string; // ARTEX source location established by the RE pass
};

export const ARTEX_IDENTITY = {
  name: "ARTEX",
  origin: "全球版，公开仓库 jiwoochris/artex-global，Go 模块路径 github.com/Autumn-27/artex",
  nature: "自主进攻型渗透测试多智能体框架（Go 后端 + Next.js 管理台）",
  archiveSha256: "6eeb78bf8e10fe88baaae38f468ac5ef8e5a3bfbd4527fdb2d6ce2190edf98ec",
  reEvidence: ["ev_6675ab14 (inspect_artifact)", "ev_34c816b4 (web graph)"],
} as const;

/** Observable fingerprints, split into the target view and the forensic view. */
export const ARTEX_FINGERPRINTS: ArtexFingerprint[] = [
  {
    id: "ua-enrich",
    view: "target",
    tell: "富化探测 UA artex-enrich/1.0：短连接、单 GET、只读 <title>、不跟重定向、默认并发 4，对很多资产同时扇出",
    source: "enrich/enrich.go",
  },
  {
    id: "ua-norma",
    view: "target",
    tell: "攻击期 WebFetch 的 norma/0.4 UA（norma SDK 默认，非 ARTEX 独有，只是旁证）",
    source: "github.com/Autumn-27/norma",
  },
  {
    id: "ua-selfupdate",
    view: "forensic",
    tell: "出站到代码仓库主机的 artex-selfupdate UA",
    source: "selfupdate/",
  },
  {
    id: "port-server",
    view: "forensic",
    tell: "默认管理服务监听 127.0.0.1:8787（--addr 可改）",
    source: "cmd/artex/main.go",
  },
  {
    id: "port-proxy",
    view: "forensic",
    tell: "录制 MITM 代理 127.0.0.1:8788（--proxy），自签 CA 解密并记录 TLS",
    source: "cmd/artex/main.go · server/manager.go",
  },
  {
    id: "proxy-env",
    view: "forensic",
    tell: "子进程被注入 HTTP_PROXY、HTTPS_PROXY、ALL_PROXY，加一组 CA 变量（SSL_CERT_FILE、CURL_CA_BUNDLE、REQUESTS_CA_BUNDLE、GIT_SSL_CAINFO、NODE_EXTRA_CA_CERTS）",
    source: "agent/worker.go proxyEnv",
  },
  {
    id: "guard-marker",
    view: "forensic",
    tell: "审计记录里的管控帧前缀「【ARTEX 平台管控·非目标防御】」",
    source: "guard/guard.go",
  },
  {
    id: "pg-graph",
    view: "forensic",
    tell: "PostgreSQL 里 exploration_nodes / assets / companies / activity 表加 agent_prompts 种子（资产图 + 探索图双图）",
    source: "db/ · server/manager.go",
  },
];

/**
 * ARTEX behaviours the owner can observe on their OWN telemetry, each routed to
 * an existing policy class and an existing module slug (hence an existing
 * actuator). Every regex is anchored on an ARTEX-unique token so it never
 * hijacks a generic phrase; generic signals keep their existing routes. `seen`
 * names ARTEX so the duel speech attributes the move.
 */
export type ArtexMove = { re: RegExp; policy: PolicyClass; slug: string; seen: string };

export const ARTEX_MOVES: ArtexMove[] = [
  {
    re: /artex[-\s]?enrich|富化(探测|扫描|查找).*(扇出|很多资产|短连接)|enrichment\s*fan/i,
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "ARTEX 自主代理的资产富化在短时间向很多资产扇出（artex-enrich/1.0 的短连接单 GET）",
  },
  {
    re: /norma\/0|artex.*(子命令|工具调用|并发).*(突发|升高|变多)/i,
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "ARTEX worker 的子命令/工具调用在短时间突发（攻击期可见 norma/0.4）",
  },
  {
    re: /:?\b8787\b|:?\b8788\b|平台管控[·.\s]*非目标|mitmproxy[-\s]?ca|artex.*(内网|实例|录制代理)/i,
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "内网出现 ARTEX 实例迹象（:8787 管理面 / :8788 录制代理 / 审计里的平台管控帧）",
  },
  {
    re: /artex[-\s]?selfupdate/i,
    policy: "scope_creep",
    slug: "governance-twin",
    seen: "出站出现 artex-selfupdate（主机上可能跑着 ARTEX 二进制）",
  },
  {
    re: /artex.*(超出已批|新工具|新数据源?|新目标|扩面)|planner.*(扩面|扩目标)/i,
    policy: "scope_creep",
    slug: "governance-twin",
    seen: "ARTEX planner 的请求超出已批准的目标/工具/数据",
  },
  {
    re: /artex.*(口令喷洒|登录失败|凭据)|口令喷洒.*(自主代理|artex)/i,
    policy: "cadence_regular",
    slug: "passkey-factory",
    seen: "ARTEX 把口令喷洒按机器速度放大，登录失败在短时间堆高",
  },
  {
    re: /artex.*(错误响应|逐个改标识符|idor|标识符.*遍历)/i,
    policy: "personalized_from_leak",
    slug: "phish-antibody",
    seen: "ARTEX 自主代理从错误响应里不断收集线索、逐个改标识符遍历",
  },
];

/** Owner-observed ARTEX telemetry → an existing move (same shape as readOpponentMove). */
export function readArtexMove(text: string): { policy: PolicyClass; slug: string; seen: string } | null {
  const hit = ARTEX_MOVES.find((move) => move.re.test(text));
  return hit ? { policy: hit.policy, slug: hit.slug, seen: hit.seen } : null;
}

const ARTEX_REF =
  /\bartex\b|artex[-\s]?enrich|norma\/0|平台管控[·.\s]*非目标|自主(进攻|攻击)代理|:?\b8787\b|:?\b8788\b|exploration_nodes/i;
const ASKS_ABOUT =
  /是什么|介绍|画像|讲讲|说说|怎么检测|如何检测|怎么识别|如何识别|取证|指纹|这是什么|对手是谁|怎么防|如何防|对方画像/i;

/**
 * True when the owner is ASKING ABOUT ARTEX (→ descriptive profile), not reporting telemetry (→ duel).
 * Any question that reports nothing counts: "8787 端口是干什么的？" asks, it does not say the port is open.
 */
export function isArtexQuery(text: string): boolean {
  return ARTEX_REF.test(text) && (ASKS_ABOUT.test(text) || isQuestionOnly(text));
}

/** The actuator an ARTEX move resolves to through the EXISTING engine path (module actuator, else policy MTD). scope_creep gates upstream. */
export function artexActuatorFor(move: { policy: PolicyClass; slug: string }): ActuatorId {
  return moduleBySlug(move.slug)?.actuator ?? planMtd(move.policy);
}

/** Self-check invariant: every ARTEX move reuses an existing module and stays inside the closed catalog or the scope gate. No sixteenth actuator. */
export function artexMovesWithinCatalog(): boolean {
  return ARTEX_MOVES.every((move) => {
    if (!moduleBySlug(move.slug)) return false; // must reuse an existing module, never invent one
    if (move.policy === "scope_creep") return true; // scope creep stops at the governance gate
    return (CLOSED_ACTUATORS as readonly string[]).includes(artexActuatorFor(move));
  });
}

/** What a matched ARTEX move ends in: scope creep stops at the human gate (no actuator is cut); everything else is one signed actuator. */
export function artexOutcomeLabel(move: { policy: PolicyClass; slug: string }): string {
  return move.policy === "scope_creep" ? "停在人工闸门，不落刀" : ACTUATOR_LABEL[artexActuatorFor(move)];
}

/**
 * Read-only spoken profile. Names the adversary, states the mapping, and
 * reasserts the boundary. One item per line: the chat bubble is pre-wrap.
 */
export function speakArtexProfile(): string {
  const bullet = (text: string) => `· ${text}`;
  const targetTells = ARTEX_FINGERPRINTS.filter((f) => f.view === "target").map((f) => bullet(f.tell));
  const forensicTells = ARTEX_FINGERPRINTS.filter((f) => f.view === "forensic").map((f) => bullet(f.tell));
  const map = ARTEX_MOVES.map((move) => bullet(`${move.seen} → ${artexOutcomeLabel(move)}`));
  return [
    `对手画像：${ARTEX_IDENTITY.name}（${ARTEX_IDENTITY.origin}）。${ARTEX_IDENTITY.nature}。这是我防守的对象，不是我要变成的东西。`,
    `这份画像是用 rea 只读拆包得来的（归档 sha256 ${ARTEX_IDENTITY.archiveSha256.slice(0, 12)}…，0 完整性矛盾），只用来认人，不复现它的进攻步骤。`,
    "",
    "目标侧能看到：",
    ...targetTells,
    "",
    "取证侧能看到：",
    ...forensicTells,
    "",
    "把对方这一手映射到已签名动作：",
    ...map,
    "",
    "边界不动：没有加第十六个动作，没有引入 Nmap/Burp/ZAP/Ghidra/Fuzzing/Kali，没有扫描、没有子进程、没有对外调用。识别归识别，落刀仍是 reviewCall 之后的那十五个。",
  ].join("\n");
}
