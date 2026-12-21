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
 *
 * Provenance of the two halves. The eight fingerprints that carry a Go source
 * path come from the read-only REA pass over the shipped archive (above). The
 * fingerprints whose source reads "BaaRai/ARTEX public docs" were added on
 * 2026-12-21 after reading only the public documentation (README / INSTALL /
 * SECURITY) of the maintained continuation github.com/BaaRai/ARTEX — no new
 * archive, no code pulled into this tree, no binary run. The continuation keeps
 * the same shape (:8787 UI, :8788 recording MITM proxy, the norma agent SDK,
 * the guard gate, the PostgreSQL dual graph) and renames or adds some
 * observables: a containerised artex-runner / artex-worker / artex-egress-proxy
 * from ghcr.io/baarai/artex, a container sandbox over the Docker socket, the
 * artex-update-check outbound UA (in place of artex-selfupdate), direct DNS
 * enrichment that bypasses the proxy, and orchestration of nuclei / httpx /
 * katana / ScopeSentry / Playwright / Ghidra / bbot. It can now also pace
 * itself (ARTEX_NOISE_PROFILE) and rewrite or drop its User-Agent, so a static
 * tell proves less than before: recognition leans on behaviour, not strings.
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
  origin: "归档拆自全球版，Go 模块路径 github.com/Autumn-27/artex",
  continuation: "维护中的续作是公开仓库 github.com/BaaRai/ARTEX（AGPL-3.0；原 Autumn-27/ARTEX 已不公开）",
  nature: "自主进攻型渗透测试多智能体框架（Go 单体后端内嵌 Next.js 管理台 + PostgreSQL）",
  archiveSha256: "6eeb78bf8e10fe88baaae38f468ac5ef8e5a3bfbd4527fdb2d6ce2190edf98ec",
  reEvidence: ["ev_6675ab14 (inspect_artifact)", "ev_34c816b4 (web graph)"],
  reviewed: "2026-12-21：只读 BaaRai/ARTEX 的公开文档，未拉取代码、未新拆归档",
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
    tell: "PostgreSQL 双图：资产图 assets / companies / task_scope，探索图 exploration_nodes / anchors / activity，外加 agent_prompts 种子",
    source: "db/ · server/manager.go（续作 README 架构图复核一致）",
  },
  {
    id: "img-containers",
    view: "forensic",
    tell: "部署成容器 artex-runner / artex-worker / artex-egress-proxy，镜像来自 ghcr.io/baarai/artex；runner 按任务起一个 worker 容器",
    source: "BaaRai/ARTEX public docs（README.md · INSTALL.md）",
  },
  {
    id: "sandbox-runner",
    view: "forensic",
    tell: "ARTEX_SANDBOX=required 的容器沙箱：runner 挂载 Docker 套接字（ARTEX_DOCKER_SOCK）按任务起 worker，配 Landlock 和一次性 ARTEX_RUNNER_TOKEN；启动时日志打印一次性 Setup token",
    source: "BaaRai/ARTEX public docs（README.md）",
  },
  {
    id: "egress-proxy",
    view: "forensic",
    tell: "worker 出站走专用 artex-egress-proxy 容器；录制代理仍是 :8788 的自签 CA MITM（-proxy），两者分开",
    source: "BaaRai/ARTEX public docs（README.md · Dockerfile.egress-proxy）",
  },
  {
    id: "ua-update-check",
    view: "forensic",
    tell: "出站更新检查的 User-Agent: artex-update-check（续作里取代旧的 artex-selfupdate）",
    source: "BaaRai/ARTEX public docs（README.md）",
  },
  {
    id: "dns-enrich-egress",
    view: "forensic",
    tell: "富化引擎直接向解析器查 DNS，不走录制代理（ARTEX_DNS_RESOLVERS 选解析器）：主机对很多目标域名的直连 DNS 扇出，HTTP 代理既不承载也不隐藏",
    source: "BaaRai/ARTEX public docs（README.md）",
  },
  {
    id: "orch-scanners",
    view: "target",
    tell: "一次作业里同时驱动 nuclei / httpx / katana、ScopeSentry、无头 Playwright、Ghidra 边车、bbot——同一操作者的多工具关联扇出；原始扫描器（nmap、nuclei 等）不被噪声档限速，仍是突发",
    source: "BaaRai/ARTEX public docs（README.md · skills/）",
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
    re: /artex[-\s]?enrich|富化(探测|扫描|查找).*(扇出|很多资产|短连接)|enrichment\s*fan|artex.*(DNS|dns).*(富化|扇出|很多域名|很多目标)|富化.*(直连|直查).*(DNS|dns)/i,
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "ARTEX 自主代理的资产富化在短时间向很多资产扇出（artex-enrich 的短连接单 GET，或直连解析器的 DNS 富化）",
  },
  {
    re: /norma\/0|artex.*(子命令|工具调用|并发).*(突发|升高|变多)/i,
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "ARTEX worker 的子命令/工具调用在短时间突发（攻击期可见 norma/0.4）",
  },
  {
    re: /:?\b8787\b|:?\b8788\b|平台管控[·.\s]*非目标|mitmproxy[-\s]?ca|artex[-\s]?(egress[-\s]?proxy|worker|runner)|ghcr\.io\/baarai\/artex|artex.*(内网|实例|录制代理|容器|镜像|沙箱|egress|docker\s*套接字)/i,
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "内网出现 ARTEX 实例迹象（:8787 管理面 / :8788 录制代理 / artex-runner·worker·egress-proxy 容器 / ghcr.io/baarai/artex 镜像 / 审计里的平台管控帧）",
  },
  {
    // Triggers on the orchestrated-tool names the refuse gate lets through:
    // nuclei/ghidra refuse on sight and can never reach here; scopesentry/bbot/
    // katana refuse only when asked for, so a victim-side line like this one is
    // heard; the seen text still names the whole toolset.
    re: /artex[^。\n]{0,40}(scopesentry|bbot|katana|httpx|playwright|多工具|多个扫描器|无头浏览器)|(?:scopesentry|bbot|katana)[^。\n]{0,24}artex/i,
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "ARTEX 一次作业里关联驱动多个扫描器（nuclei/httpx/katana、ScopeSentry、无头 Playwright、Ghidra 边车、bbot）",
  },
  {
    re: /artex[-\s]?selfupdate|artex[-\s]?update[-\s]?check/i,
    policy: "scope_creep",
    slug: "governance-twin",
    seen: "出站出现 artex-selfupdate 或 artex-update-check（主机上可能跑着 ARTEX 二进制）",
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
    `${ARTEX_IDENTITY.continuation}。${ARTEX_IDENTITY.reviewed}。续作能调低噪声（quiet 档限速、抖动、遇 429/503 退避）并改写或省略 User-Agent，所以静态指纹更不可靠——认它要看行为，不是看某个字符串。`,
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
