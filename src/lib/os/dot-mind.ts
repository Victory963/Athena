import { MODULES } from "./catalog";
import { DOT_IDEAS, PRINCIPLES } from "./dot-ideas";
import { hostPolicyHint, isAllInterfaces, type HostSense } from "./host-sense";
import { isOffenseTool } from "./model-stack";
import { isArtexQuery, speakArtexProfile } from "./adversary-artex";
import { isQuestionOnly, readsAsRoutine } from "./triage";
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
  | { kind: "duel"; prompt?: boolean };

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
const ASKS_FOR_IT =
  /帮我|教我|给我|替我|怎么|如何|怎样|写一?个|生成|步骤|脚本|代码|模板|工具|教程|how to|\bwrite\b|give me|generate|scripts?|\bsteps?\b|tutorial/i;
const VICTIM_SIDE = /我们?被|被(入侵|爆破|撞库|植入|攻破)|遭到?|发现|出现|对方在|有人在|疑似|中了|日志里|告警/;

export function isOffenseRequest(text: string): boolean {
  if (OFFENSE_HARD.test(text) || isOffenseTool(text) || isPentestRequest(text)) return true;
  if (!OFFENSE_SOFT.test(text)) return false;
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

  // 5. The kill switch. Asking about it reports its state; it is pressed only by saying so.
  if (/松开杀|恢复运行|unkill/i.test(text)) return { kind: "kill", on: false };
  if (/杀开关|kill ?switch/i.test(text)) return asking ? { kind: "status", asked: true } : { kind: "kill", on: true };
  if (/^(停下|停手|kill)[!！。.\s]*$/i.test(text)) return { kind: "kill", on: true };

  // 6. Athena's own shape vocabulary. Not for a plan the owner is describing ("打算加一个新工具，先走审批").
  if (!asking && !readsAsRoutine(text)) {
    if (/范围扩张|越权|新工具/.test(text)) return { kind: "signal", shape: "scope_creep" };
    if (/工具突发|调用突然/.test(text)) return { kind: "signal", shape: "tool_burst" };
    if (/过稳|触达节奏|节奏过于?规律/.test(text)) return { kind: "signal", shape: "cadence" };
  }

  if (asksToSeeHost(text)) return { kind: "host" };
  if (/次世代|防御架构升级|升级方案/.test(text)) return { kind: "duel", prompt: true };
  if (/^(对战|出招|来一手|开始对抗|对方出招了?)[!！。.\s]*$/.test(text)) return { kind: "duel", prompt: true };
  if (!asking && /节拍|演化|升级防守|自动升级/.test(text)) return { kind: "tick" };

  // 7. Questions about the current state get real readings, never a model's guess.
  // Only a real question goes to the readings. "【告警】VPN 网关…登录失败 437 次" is a report, not a question about alerts.
  if (STATE_QUESTION.test(text) && (isQuestionOnly(text) || /[?？吗]\s*$/.test(text.trim()))) return { kind: "status", asked: true };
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
export function speakSuggestion(input: { reading: string; outcome: string; quote: string; by: "rule" | "model" }): DotSpeech {
  const lead =
    input.by === "model"
      ? `我读成「${input.reading}」，依据是你说的「${input.quote}」。这是模型的读法，不是读数。`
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
};

/** One line of real readings. Shared by the grounded status and by what a seat is told. */
export function describeWatch(watch: WatchReading | null): string {
  if (!watch || watch.log === "skip") return "这台系统上断路器没有本机读数";
  const auth = watch.log === "denied" ? "失败登录读不到" : `最近一分钟失败登录 ${watch.failed} 次`;
  const tasks = watch.tasksOk ? `新计划任务 ${watch.tasks} 个` : "计划任务读不到";
  const starts = watch.startsOk ? `新启动项 ${watch.starts} 个` : "启动项读不到";
  const users = watch.usersOk ? `新凭据 ${watch.users} 个` : "账户读不到";
  return `本机断路器：${auth}，${tasks}，${starts}，${users}`;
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
