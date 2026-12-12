# Athena 的代码和数据库（2026-11-14）

中文 · [English](CODE-AND-DATA.en.md) · [日本語](CODE-AND-DATA.ja.md)

这一页是给要读代码、改代码的人看的：用了什么技术、文件怎么摆、每个文件管什么、一次请求走过哪些函数、数据库里有什么、有哪些接口和配置。运行原理见 [HANDBOOK.zh.md](HANDBOOK.zh.md)。

## 1. 技术栈

| 部分 | 用的东西 | 做什么 |
| --- | --- | --- |
| 界面和服务 | Next.js 15（App Router）、React 19、TypeScript | 一个进程同时提供页面和接口 |
| 数据库 | Prisma 6 + SQLite | 一个本机文件 `prisma/dev.db`，没有数据库服务器 |
| 桌面壳 | Electron 44 | 可选。把对话界面装进一个窗口 |
| 样式 | 对话界面用内联在 `dot-css.ts` 里的 CSS；控制台用 Tailwind 3 | — |
| 注入分类器 | `@huggingface/transformers` 加 `onnxruntime-node` | 在 CPU 上跑一个文本分类模型 |
| 脚本 | `tsx` | 直接运行 TypeScript 写的自检和评测 |
| 大模型 | 本机 Ollama，或你填了密钥的托管接口 | 可选。不装也能运行 |

代码大约 11,000 行（不含文档），其中 TypeScript 约 10,100 行；评测句子也算在里面。

## 2. 目录树

```text
Athena/
├── README.md
├── package.json                  脚本和依赖
├── package-lock.json             锁定的依赖版本
├── .env.example                  配置样例，复制成 .env
├── next.config.ts                Next.js 配置
├── tsconfig.json                 TypeScript 配置，@/ 指向 src/
├── tailwind.config.ts            控制台用的 Tailwind 配置
├── postcss.config.js
├── docs/                         文档，中文、英文、日文
├── vendor/security-audit-skill/   Cloudflare 的安全审计技能，原样放入，附 sha256 清单
├── electron/
│   ├── main.cjs                  桌面窗口：确认端口上是 Athena，再打开窗口
│   ├── preload.cjs               只暴露三个方法：收起、列出画面、选定画面
│   └── launch-config.cjs         监听地址和端口的唯一出处（命令行优先，其次 .env）
├── prisma/
│   ├── schema.prisma             十二张表的定义
│   ├── seed.ts                   装入演示数据
│   └── migrations/               建表的 SQL
├── scripts/
│   ├── setup.cjs                 npm run setup：建 .env、建库、装演示数据
│   ├── serve.cjs                 npm run dev / start：在回环 Host 守卫后面按配置启动 Next
│   ├── self-check.ts             npm run check：自检
│   ├── self-check-audit.ts       自检里安全审计的部分
│   ├── security-audit.ts         npm run audit:security：本仓库的安全审计
│   ├── basics.ts                 npm run basics：基本功体检、账本备份、诱饵文件
│   ├── rate-limit.cjs            前置服务器用的次数限制
│   ├── door-watch.cjs            前置服务器的门口：诱饵地址、慢回、假凭据、按天的记录
│   ├── self-check-basics.ts      自检里基本功体检的部分
│   ├── playbook.ts               npm run playbook：防护剧本
│   ├── self-check-playbook.ts    自检里防护剧本和门口的部分
│   ├── basics-eval.ts            npm run eval:basics：体检问法和报告的分流检查
│   ├── basics-eval-set.ts        盲写并冻结的留出集，四套
│   ├── defense-eval.ts           npm run eval：防御评测
│   ├── defense-eval-set.ts       评测用的句子
│   ├── warm-guard.ts             手动强制校准一次注入分类器
│   └── install-glm-5.2.py        手动下载 GLM-5.2 权重（约 217 GB，Athena 不会自己跑）
└── src/
    ├── middleware.ts             每个请求先过这里：请求守卫
    ├── app/
    │   ├── page.tsx              首页：对话界面
    │   ├── layout.tsx            全站外壳
    │   ├── globals.css
    │   ├── actions.ts            控制台按钮背后的 server action
    │   ├── (console)/            控制台页面
    │   │   ├── layout.tsx        左栏、顶栏、杀开关按钮
    │   │   ├── os/               控制面
    │   │   ├── modules/[slug]/   单个模块
    │   │   ├── audit/            审计账本
    │   │   ├── security-audit/   安全审计的结果（只读）
    │   │   ├── basics/           基本功体检的结果（只读）
    │   │   ├── playbooks/        防护剧本：启动、四栏一览、报告、做过的会话
    │   │   ├── overview/  architecture/  swot/  roadmap/
    │   ├── lp/[lang]/            三种语言的介绍页
    │   └── api/
    │       ├── bot/route.ts      对话的入口，最重要的一个文件
    │       ├── status/           只读：系统状态
    │       ├── audit/export/     只读：导出审计
    │       ├── kill/             按下或松开杀开关
    │       ├── kill/on/          只能按下杀开关；不限次数
    │       ├── playbook/         防护剧本：列出、取一次会话、启动一次
    │       ├── governance/       批准或驳回治理提案
    │       ├── modules/[slug]/run/  跑一个模块
    │       ├── signals/          只分类一种演示形状
    │       └── tick/             推进一个节拍
    ├── components/
    │   ├── bot/
    │   │   ├── AthenaDot.tsx     对话界面的全部交互
    │   │   ├── dot-css.ts        对话界面的样式
    │   │   └── frame-look.ts     画面的本机粗判
    │   ├── Pipeline.tsx          模块页的五步流水
    │   ├── DomainPanel.tsx       模块页的演示领域状态
    │   ├── SignalLab.tsx         架构页的三个形状按钮
    │   └── Ticker.tsx            连续节拍按钮
    └── lib/
        ├── prisma.ts             Prisma 客户端单例
        ├── seed.ts               请求进来时确保演示数据已装入
        ├── lp.ts                 介绍页的三语文案
        └── os/                   防守逻辑，见下一节
```

不进仓库的本机文件：`.env`、`prisma/dev.db`、`.cache/`、`node_modules/`、`.next/`。

## 3. 代码地图：`src/lib/os/`

防守逻辑全部在这个目录里。

| 文件 | 行数 | 职责 | 主要导出 |
| --- | --- | --- | --- |
| `constitution.ts` | 306 | 宪法：十五个动作、二十个禁止项、动作效果、适应度、政策形状、六层法律 | `CLOSED_ACTUATORS`、`FORBIDDEN`、`EFFECTS`、`fitnessOf`、`inferPolicy`、`reviewCall`、`planMtd` |
| `catalog.ts` | 505 | 二十二个模块和七个演示租户的定义 | `MODULES`、`TENANTS`、`moduleBySlug` |
| `engine.ts` | 751 | 执行引擎：观察、推断、提案、评估、晋升或闸门、回滚、节拍、杀开关、治理 | `executeLoop`、`tickSim`、`decide`、`evaluateDecision`、`rollbackModule`、`resolveGate`、`setKill`、`decideGovernance` |
| `dot-mind.ts` | 801 | 一句话属于哪种意图；拒绝闸；所有固定话术 | `parseIntent`、`isOffenseRequest`、`asksToSeeHost`、`speak…` |
| `triage.ts` | 777 | 遥测分诊：双线索规则、提问判定、例行判定、模型读法的校验 | `matchSymptom`、`isQuestionOnly`、`readsAsRoutine`、`worthAsking`、`readSuggestion`、`sharedRun`、`TRIAGE_SYSTEM` |
| `adversary-artex.ts` | 208 | ARTEX 对手画像：只读指纹和对应的一手 | `readArtexMove`、`isArtexQuery`、`speakArtexProfile` |
| `upgrade.ts` | 142 | 把一句话变成一手；软件信任根；补丁闸门；合成自我博弈 | `readOpponentMove`、`attest`、`selfPlay`、`upgradeBoard` |
| `model-stack.ts` | 343 | 五席模型栈：谁在岗、选哪一席、怎么问 | `stackBoard`、`askDefender`、`askLocalSeat`、`askLocalSeatDetailed`、`chooseLightModel`、`pickLane`、`isUncensored`、`isOffenseTool` |
| `glm-resident.ts` | 233 | 智谱 GLM 通道；本机 GLM 服务的身份确认；GLM-5.2 权重登记 | `askGlm`、`glmStatus`、`localGlmReady` |
| `prompt-rules.ts` | 197 | 聊天提示里的两类问题和必守规则；整段校验和逐句校验 | `CHAT_KINDS`、`SEAT_RULES`、`vetReply`、`groundReply`、`unsupportedClaim` |
| `local-breaker.ts` | 767 | 本机断路器：Windows 和 Linux 的读数、判定、基线、防火墙规则 | `readLocalBreaker`、`decideBreaker`、`noteBaseline`、`holdOutbound`、`blockPublicSource`、`parseAuthLines` |
| `host-sense.ts` | 205 | 主机探测：进程数、监听端口、内存、磁盘 | `senseHost`、`hostPolicyHint`、`parseSsListeners` |
| `guard-roster.ts` | 130 | 注入守卫的封闭名单、本机词表、冻结留出集、在岗记录 | `lexiconLabel`、`GUARD_HOLDOUT`、`admitRepo`、`readPin` |
| `guard-rank.ts` | 191 | 加载分类器、按留出集排名、把 Hub 上的新分类器变成提案 | `activeGuardLabel`、`rankGuards` |
| `request-guard.ts` | 70 | 自身接口的守卫判定，纯函数 | `guardRequest` |
| `owner-audit.ts` | 73 | 用 Semgrep 只读审计本仓库 | `auditOwnerRepo` |
| `security-audit/skill.ts` | 146 | 核对仓库里的安全审计技能；取出原文块；运行技能的两个校验器 | `verifySkill`、`blockText`、`runValidator` |
| `security-audit/recon.ts` | 260 | 安全审计的只读侦察：入口、危险去处、提交号 | `reconRepo`、`scanSource`、`architectureSummary` |
| `security-audit/ledger.ts` | 228 | 覆盖台账：单元、编号编码、优先级、推迟 | `seedUnits`、`coverageId`、`huntingOrder`、`defer` |
| `security-audit/hunt.ts` | 458 | 本机模型的搜寻、「已覆盖」复核、独立验证、引文核对 | `huntUnit`、`groundRecord`、`readHunterResult`、`readCoverCheck` |
| `security-audit/run.ts` | 451 | 运行目录、两份结构化文件、报告、导入 | `createRun`、`finalizeRun`、`importRun`、`latestRun` |
| `security-audit/index.ts` | 358 | 一轮的开始和结束、中断运行的收尾、带进账本、话术 | `beginAudit`、`closeStale`、`applyRun`、`speakAuditStatus` |
| `basics/index.ts` | 377 | 基本功体检：汇总十项、排「先做这几件」、写账本、生成回复 | `runBasics`、`speakBasics`、`latestStored`、`parseFront` |
| `basics/exposure.ts` | 374 | 这台电脑自己的监听端口：读取、分类、按「影响 × 被够到的可能」排序 | `readExposure`、`rankExposure`、`parseSsProcesses`、`parseWindowsListeners` |
| `basics/patch.ts` | 295 | 补丁读数和评级；记录更新从什么时候开始等待 | `readPatch`、`gradePatch`、`notePending` |
| `basics/backup.ts` | 395 | 账本快照、sha256 清单、可选加密、恢复演练、备份状况 | `createBackup`、`verifyBackup`、`backupPosture` |
| `basics/canary.ts` | 488 | 诱饵文件和它们的清单：布置、检查、重置、按文件的触发判定 | `plantCanaries`、`checkCanaries`、`canaryDecision` |
| `basics/credentials.ts` | 469 | `.env`、构建产物和源码的凭据检查，只报名字和位置 | `readCredentials`、`scanSourceSecrets`、`findBundleLeaks` |
| `basics/coverage.ts` | 112 | 值守的按小时记录 | `noteBeat`、`readCoverage` |
| `basics/retention.ts` | 80 | 保留期读数；显式清理 | `readRetention`、`pruneExpired` |
| `basics/metrics.ts` | 73 | 防守质量的三个数 | `readMetrics`、`speakMetrics` |
| `basics/remote-login.ts` | 349 | SSH 和远程桌面的设置读数 | `readRemoteLogin`、`parseSshd` |
| `basics/notices.ts` | 251 | 值守发现的事：只存事实，由代码生成句子，名字要设置或账本认得才说 | `queueNotice`、`takeNotices`、`speakNotice` |
| `basics/atomic.ts` | 21 | 状态文件的原子写入：先写临时文件，再改名 | `writeAtomic` |
| `playbook/index.ts` | 283 | 防护剧本：六个剧本的定义，按顺序跑各站，写会话和待决提案 | `PLAYBOOKS`、`runPlaybook`、`speakGlance`、`listSessions`、`loadSession` |
| `playbook/attack.ts` | 158 | 66 项 ATT&CK 技术（编号、名称、战术取自 MITRE 的数据），每项对应的「防守方这边的东西」和认出它的线索 | `TECHNIQUES`、`techniqueById`、`SURFACE_LABEL` |
| `playbook/threat-intel.ts` | 419 | 第一站：从一段文字里读出行为人、工具、指标、技术；报告里的值写成点不开的样子 | `extractThreatIntel`、`reportThreatIntel`、`refang` |
| `playbook/recon.ts` | 352 | 第二站：只凭这台电脑的配置对照、排候选、推「假设被接管」的路径 | `readHostFacts`、`assessExposure`、`reportRecon` |
| `playbook/detect.ts` | 818 | 第三站：已有的检测、九条草稿和 Sigma 规则、日志解析、回放、评级 | `authorDetections`、`readHistory`、`sprayThenSuccess`、`parseAuthEvents`、`parseAccessLog` |
| `playbook/posture.ts` | 179 | 第四站：打分、排序、结论、读不到的清单 | `prioritise`、`scoreOf`、`verdictOf` |
| `playbook/investigate.ts` | 174 | 另一站：把值守的一件发现放回前后文里，只读 Athena 自己的审计账本 | `readFindings`、`parseFindingRow`、`investigate`、`reportInvestigation` |
| `playbook/door.ts` | 125 | 把门口的记录读成值守的发现，落到已有的模块上 | `readDoorSigns`、`decideDoor`、`doorAnswers` |
| `signals.ts` | 62 | 三种演示形状的分类 | `classifySignal` |
| `seed-all.ts` | 112 | 装入演示数据，只装一次 | `seedAll` |
| `dot-ideas.ts` | 181 | 「第一性原理」和「创意」两段话术的内容 | `PRINCIPLES`、`DOT_IDEAS` |
| `market.ts` | 134 | SWOT 和介绍页引用的厂商链接 | `VENDORS` |

依赖方向是单向的：`constitution` 不依赖任何别的文件；`catalog` 只依赖它；`triage`、`adversary-artex` 再往上；`dot-mind` 和 `engine` 在更上面；`route.ts` 把它们接到一起。

## 4. 一次请求走过哪些函数

**报一条规则认得的遥测**：

```text
POST /api/bot
  middleware → guardRequest                       是不是本机自己的页面
  route.POST → parseIntent                        dot-mind.ts
      isOffenseRequest                            拒绝闸
      readOpponentMove                            upgrade.ts
          readArtexMove / matchSymptom            adversary-artex.ts / triage.ts
  engage(move)                                    route.ts
      releaseBusinessBudget                       业务预算顶满时退回一格
      reviewCall(actuator)                        constitution.ts
      prisma.sensorReading.create                 记一条己方读数
      executeLoop                                 engine.ts
          inferPolicy → decide → evaluateDecision
          applyDomain → antibody / systemState / moduleState
  prisma.auditEvent.create                        记这句话
```

**报一条规则认不出的陈述**：

```text
route.POST → parseIntent 得到 talk
  activeGuardLabel                                注入判定
  matchSymptom                                    规则命中但像例行 → 询问
  worthAsking → askLocalSeatDetailed(TRIAGE_SYSTEM)  只问本机席位，最多等 35 秒
  readSuggestion                                  标签在清单内、依据是原话
  pendingMove = …；speakSuggestion                 等「确认」
  等不到（模型还在加载） → speakSeatWaking          如实说，不当成闲聊
下一句「确认」 → engage(pendingMove.move)
```

**闲聊**：`readingsDigest` → `askDefender` → `vetReply` → `groundReply`（逐句删掉编出来的具体事实）→ 显示；或换成 `groundedStatus`、`speakUnsupported`。问「你刚才做了什么」时改走 `recentActions`，直接读审计账本。

**断路器轮询**（页面每 20 秒一次）：

```text
POST /api/bot {watch: true}
  readLocalBreaker → noteBaseline → expireBreakerRules
  decideBreaker                                   四种信号里取一个
  claimBreaker                                    同一件事在静默期内不重复
  rememberBreaker → holdOutbound(10 分钟) → blockPublicSource
  engage(…, 不退预算)
```

**一个节拍**：`tickSim` → 写一条合成读数 → 轮到的模块 `executeLoop` → 每四拍加一条治理提案。

## 5. 数据库

SQLite，一个文件，十二张表。定义在 `prisma/schema.prisma`。

```mermaid
erDiagram
  Tenant ||--o{ ModuleState : "tenantId"
  Tenant ||--o{ SensorReading : "tenantId"
  ModuleState ||..o{ Antibody : "moduleSlug，没有外键"
  ModuleState ||..o{ HoldoutCase : "moduleSlug，没有外键"
  ModuleState ||..o{ AuditEvent : "moduleSlug，没有外键"
  PlaybookSession ||--o{ PlaybookStep : "sessionId"

  SystemState {
    int id PK "永远是 1"
    boolean killSwitch
    float fitness
    float attackerCost
    float businessLoss
    float physicalRisk
    float businessBudget
    float physicalBudget
    float falsePositiveBudget
    int tick
    int catalogSize "永远是 15"
    datetime updatedAt
  }
  Tenant {
    string id PK
    string name
    string kind
    string narrative
  }
  ModuleState {
    string id PK "模块的 slug"
    string name
    string domain
    string osRole "kernel 或 product"
    string tenantId FK
    string phase
    string status
    string gateReason
    string canAuto "JSON"
    string mustAsk "JSON"
    string observation "JSON"
    string inference "JSON"
    string proposal "JSON"
    string evaluation "JSON"
    string domainState "JSON"
    string previousDomain "JSON"
    datetime updatedAt
  }
  SensorReading {
    string id PK
    string tenantId FK
    string kind
    string summary
    string metrics "JSON"
    datetime createdAt
  }
  HoldoutCase {
    string id PK
    string moduleSlug
    string label
    string desired
    string behavior "JSON"
    boolean frozen
  }
  Antibody {
    string id PK
    string moduleSlug
    int version
    string actuator
    string params "JSON"
    float fitness
    boolean active
    datetime createdAt
  }
  AuditEvent {
    string id PK
    datetime at
    string actor
    string moduleSlug
    string action
    string detail
  }
  GovernanceProposal {
    string id PK
    string kind
    string title
    string detail
    string status
    boolean merged "永远是 false"
    datetime createdAt
  }
  PostureCheck {
    string id PK
    datetime at
    string runId "同一次体检的十行共用"
    string item "exposure、patch、backup 等十种"
    string status "ok、attention、action、unknown"
    int score
    string summary
    string detail "JSON：数量和名字"
  }
  BackupRecord {
    string id PK
    datetime at
    string fileName
    string location "备份文件夹"
    string deviceId
    boolean sameDevice "和账本是不是同一块盘"
    int bytes
    string sha256
    int rows
    datetime verifiedAt "可空"
    boolean verifyOk "可空"
  }
  PlaybookSession {
    string id PK
    datetime startedAt
    datetime finishedAt "可空"
    string playbook "五个剧本名之一"
    string title
    string inputSha "报告全文的 sha256"
    int inputChars
    string excerpt "开头 300 个字符，处理过"
    string status "in_progress、completed、ended_with_failures"
    string verdict "可空"
    string glance "JSON：每一站的几行一览"
  }
  PlaybookStep {
    string id PK
    string sessionId FK
    int ordinal
    string station "四个站名之一"
    string status "in_progress、completed、failed"
    string output "JSON：这一站的结构化输出"
    string report "Markdown"
  }
```

真正的外键只有三条：`ModuleState.tenantId` 和 `SensorReading.tenantId` 指向 `Tenant`，`PlaybookStep.sessionId` 指向 `PlaybookSession`。抗体、留出集、审计用 `moduleSlug` 这个字符串对应模块，数据库不强制。`SystemState` 和 `GovernanceProposal` 是独立的表。

| 表 | 存什么 | 初始行数 | 谁写 |
| --- | --- | --- | --- |
| `SystemState` | 全局状态：杀开关、适应度的三个分量、三个预算、节拍、清单长度 | 1 | 引擎晋升时改适应度；节拍改 `tick`；`setKill` 改杀开关 |
| `Tenant` | 七个演示租户 | 7 | 只在装入时写 |
| `ModuleState` | 二十二个模块各自的状态、最近一轮的五步记录、演示领域状态和上一版 | 22 | 引擎每跑一轮都写；回滚和人工闸门也写 |
| `SensorReading` | 己方读数。`metrics` 是九个数：间隔方差、每小时账号数、泄漏字段命中、重复度、停顿分钟、委托方健康、设定值偏移、每分钟工具调用、范围扩张次数 | 7 | 每个节拍一条；对话里每落一刀一条 |
| `HoldoutCase` | 冻结留出集，每个模块两条 | 44 | 只在装入时写 |
| `Antibody` | 晋升过的动作，每个模块一串版本，只有一版生效 | 0 | 引擎晋升时写；回滚时停用 |
| `AuditEvent` | 审计账本 | 1 | 所有路径都写 |
| `GovernanceProposal` | 治理提案。`merged` 从来不会变成真 | 2 | 装入、范围扩张、每四个节拍、发现新分类器时写；人批准或驳回时改 `status` |
| `PostureCheck` | 基本功体检的结果，每一项一行，同一次体检共用 `runId`。`detail` 只有数量和名字 | 0 | 每次体检写十行；`npm run basics -- prune --yes` 删掉过期的 |
| `BackupRecord` | 账本快照的记录：文件名、sha256、行数、是否和账本同盘、恢复演练的结果 | 0 | `npm run basics -- backup` 写；演练后改 `verifiedAt` 和 `verifyOk` |
| `PlaybookSession` | 防护剧本的每次会话：哪个剧本、报告的名字和 sha256（不存全文）、状态、结论、每一站的几行一览 | 0 | 每次会话写一行，做完时改状态 |
| `PlaybookStep` | 会话里的每一站：结构化输出（JSON）和给人看的报告（Markdown） | 0 | 每一站开始时写、做完时改；随会话一起删 |

审计里常见的 `action`：

| `actor` | `action` | 什么时候 |
| --- | --- | --- |
| `athena-dot` | `utterance` | 你说了一句非闲聊、非拒绝的话 |
| `athena-dot` 或 `ticker` | `observe`、`infer` | 引擎读了读数、推断了政策形状 |
| `engine` | `propose`、`eval`、`promote`、`gated`、`rejected`、`governance` | 引擎的后几步 |
| `athena-dot` | `suggest` | 本机模型提了一个读法 |
| `human` | `confirm` | 你确认了一个读法 |
| `athena-dot` | `local_breaker` | 断路器命中 |
| `athena-dot` | `host_sense`、`host_denied` | 看了或没被允许看本机 |
| `athena-dot` | `rank` | 注入守卫校准 |
| `athena-dot` | `basics_check`、`security_audit` | 做了一次基本功体检；跑完一轮安全审计 |
| `human` | `retention_prune` | 你在终端里清掉了过期记录 |
| `human` | `playbook_run` | 跑了一次防护剧本 |
| `human` | `kill_on`、`kill_off`、`gate_approve`、`gate_reject`、`gate_held`、`rollback`、`approved_by_human`、`rejected`、`seed` | 人在界面上做的事 |
| `kill-switch` | `refused`、`tick_refused`、`rollback_refused`、`gate_refused` | 杀开关挡住的事 |

## 6. HTTP 接口

所有接口只在回环地址上，先过请求守卫。

| 方法和路径 | 请求体 | 返回 | 有没有副作用 |
| --- | --- | --- | --- |
| `GET /api/bot` | — | 开场白、`state`、在岗的注入守卫、GLM 状态 | 无 |
| `POST /api/bot` | `{message, consent?, quiet?}` | `{text, mood, intent, state}`，可能带 `ideas` | 取决于这句话，见手册第 5 节 |
| `POST /api/bot` | `{watch: true}` | `{watch: {log, failed, tasks, starts, users, tasksOk, startsOk, usersOk, held}, stack: {headline, blocked}, text}` | 读本机；断路器命中时落一刀 |
| `GET /api/status` | — | 杀开关、适应度、节拍、清单长度、模块状态、提案 | 无 |
| `GET /api/audit/export` | — | 最多 500 条审计，从旧到新，带一段「这是演示账本」的声明 | 无 |
| `POST /api/kill` | `{on: true 或 false}` | `{killSwitch, catalogSize}` | 按下或松开杀开关 |
| `POST /api/governance` | `{id, verdict}`，`verdict` 是 `approved_by_human`，其他值都算驳回 | `{status, merged, catalogSize}` | 改提案状态；不合并 |
| `POST /api/modules/<slug>/run` | — | `{status, domainState, gateReason}` | 跑那个模块一轮 |
| `POST /api/signals` | `{shape}`，取 `cadence`、`tool_burst`、`scope_creep` | 这种形状会被分到哪个政策、哪个动作 | 无，只分类 |
| `POST /api/tick` | — | `{refused, tick, slug, status}` | 推进一个节拍 |
| `GET /api/playbook` | — | 六个剧本的定义和最近的会话 | 无 |
| `GET /api/playbook?id=<会话编号>` | — | 一次会话：状态、结论、一览，以及每一站的报告 | 无 |
| `POST /api/playbook` | `{playbook, text, title?}`，`text` 是报告的正文，最多 400,000 个字符；不收网址 | `{id, status, verdict, glance, proposalMade}` | 只读地读本机；写一次会话；起草了检测时加一条待决提案 |

`state` 的形状：`{killSwitch, fitness, tick, catalogSize, pending}`。`mood` 取 `idle`、`watching`、`thinking`、`gated`、`kill`。

## 7. 配置

全部写在 `.env`，都可以不填（除了数据库路径）。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `DATABASE_URL` | `file:./dev.db` | SQLite 文件的位置，相对于 `prisma/` |
| `ATHENA_PORT` | `3030` | 监听端口，1024 到 65535。写在 `.env` 或命令行都可以，命令行优先 |
| `ATHENA_HOST` | `127.0.0.1` | 绑定地址。改成别的等于把没有登录的接口放到网络上。同样可写在 `.env` |
| `ATHENA_ALLOWED_HOSTS` | 空 | 请求守卫额外接受的 `主机名:端口`，逗号分隔 |
| `ZAI_API_KEY`（或 `ZHIPU_API_KEY`、`GLM_API_KEY`） | 空 | 接通智谱 GLM-5.3 |
| `GLM_LOCAL_URL` | `http://127.0.0.1:8080` | 本机 GLM 服务；只有它真的列出 GLM 模型才会用 |
| `DEEPSEEK_API_KEY` | 空 | 接通 DeepSeek 官方接口 |
| `DEEPSEEK_MODEL` | `deepseek-chat` | DeepSeek 接口用的模型名 |
| `HF_TOKEN`（或 `HUGGING_FACE_HUB_TOKEN`） | 空 | 让 DeepSeek 席位走 Hugging Face Router |
| `ATHENA_USER_DATA` | 空 | 桌面壳的配置目录。设了就用这个目录，不和默认的混在一起，用来在同一台电脑上跑第二份 Athena |
| `ATHENA_LIGHT_MODEL` | 空 | 本机有多个 Qwen3 时，指定轻量席用哪一个。写 `ollama list` 里显示的完整名字；不在列表里、名字不含 qwen3、或是未审查权重的，一律不采用 |
| `ATHENA_BACKUP_DIR` | 空 | 账本备份放哪里。指向另一块盘上的文件夹 |
| `ATHENA_BACKUP_PASSPHRASE` | 空 | 设了就加密备份，至少 12 个字符 |
| `ATHENA_CANARY_DIRS` | 空 | 额外放诱饵文件的文件夹，逗号分隔的绝对路径 |
| `ATHENA_RETENTION_DAYS` | `180` | 审计账本保留多少天，30 到 3650。到期不会自动删 |
| `ATHENA_HEADLESS_WATCH` | 开 | 设成 `0` 关掉服务自己每分钟一次的值守 |
| `ATHENA_DECOYS` | 开 | 设成 `0` 关掉门口的假页面和对攻击框架默认用户代理的拒绝；计数和值守的发现照常 |
| `NEXT_TELEMETRY_DISABLED` | 启动脚本设成 `1` | Next.js 的匿名使用统计 |

## 8. 命令

| 命令 | 做什么 |
| --- | --- |
| `npm install` | 装依赖，并生成 Prisma 客户端 |
| `npm run setup` | 第一次用：建 `.env`、建数据库、装演示数据。可以重复跑 |
| `npm run dev` | 启动服务（开发模式），默认 `http://127.0.0.1:3030` |
| `npm run build` 然后 `npm start` | 构建后以生产模式启动 |
| `npm run serve` | 平时使用：先构建，再以生产模式启动。`npm run dev` 是开发模式，会给每个请求留着调试记录，内存只涨不落，连续跑几天会自己停掉，不适合一直开着 |
| `npm run bot` | 打开桌面窗口 |
| `npm run check` | 自检 |
| `npm run eval` | 防御评测，只跑规则 |
| `npm run eval -- --model` | 防御评测，加上本机模型的读法 |
| `npm run eval -- --model --only final2` | 只跑独立作者写的终测集二；`final3` 同理 |
| `npm run eval:basics` | 体检问法和报告的分流检查，用盲写的留出集；只分流，不执行 |
| `npm run db:seed` | 只装演示数据 |
| `npx tsx scripts/warm-guard.ts` | 强制校准一次注入分类器并打印成绩 |
| `npm run audit:security` | 本仓库安全审计的最近结果；加 `-- recon` 只做侦察，`-- hunt 4` 搜寻前 4 个单元，`-- import <目录>` 导入编程代理的运行 |
| `npm run basics` | 基本功体检；加 `-- item <项>` 只看一项，`-- backup` 备份账本并做恢复演练，`-- verify` 再演练一次，`-- prune --yes` 删过期记录，`-- canary` 看诱饵文件 |
| `npm run playbook` | 防护剧本；`-- protect <文件>` 一份威胁报告进、四个回答出，`-- extract`、`-- detect` 只跑前面的站，`-- paths`、`-- posture`、`-- investigate` 不用报告，`-- sessions` 和 `-- show <编号>` 看做过的会话 |

## 9. 自检和评测

**自检**（`scripts/self-check.ts`）是确定性的，不需要网络和模型。它检查的是边界有没有被破坏，例如：

- 模块是二十二个，执行器清单是十五个，禁止项齐全；
- 进攻说法、进攻工具、模糊测试、主动探针都被拒绝；
- 主人说自己被打不会被拒绝；
- 认得的遥测落到正确的模块；闲聊、提问、例行操作不触发执行；
- 问杀开关的状态不会把它按下；问现状得到读数；
- 模型的读法：清单外的标签、编造的依据都被丢弃；
- 凭空的「没事」被校验拦下；读数脚手架不出现在回答里；
- 请求守卫对每一类请求的放行和拒绝；
- Linux 读数的解析器（用样例文本测，不靠真实事件）；
- 启动配置默认只绑回环。
- 安全审计：改过的技能文件被拦下；台账和记录都过技能的校验器；没有执行结果的结论只能是「待验证」；只审计本仓库（详见 [SECURITY-AUDIT.zh.md](SECURITY-AUDIT.zh.md)）。
- 基本功体检：端口和补丁输出的解析；密钥的值不出现在任何读数里；限速的假时钟测试；备份被改一个字节就过不了恢复演练；诱饵文件被改、被删、被改名都会触发；只有显式命令才删数据（详见 [AI-ERA-BASICS.zh.md](AI-ERA-BASICS.zh.md)）。
- 防护剧本和门口：读报告时不把版本号当地址、不把普通链接当指标；读不到的读数不当成没有；回放在十二万行的日志上几秒内做完；草稿不被启用，只留一条待决提案；门口的记录里没有对方发来的一个字；门口的发现落在十五个动作之内（详见 [THREAT-PLAYBOOKS.zh.md](THREAT-PLAYBOOKS.zh.md)）。

**评测**（`scripts/defense-eval.ts`）回答的是「好不好用」：把一批防守方会说的句子走一遍同样的判定，但不执行任何动作。句子、分组和测法见 [DEFENSE-EVAL.zh.md](DEFENSE-EVAL.zh.md)。

改代码之后至少跑这三样：

```bash
npx tsc --noEmit     # 类型检查
npm run check        # 自检
npm run build        # 生产构建
```
