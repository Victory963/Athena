# Athena 的大模型、通信和数据流（2026-11-14）

中文 · [English](MODELS-AND-DATA-FLOW.en.md) · [日本語](MODELS-AND-DATA-FLOW.ja.md)

这一页回答四个问题：能用哪些大模型；各部分之间怎么通信；大模型不在（断网、没密钥、被断路器按住）时怎么分析；哪些数据会离开这台电脑、哪些留在本机。运行原理见 [HANDBOOK.zh.md](HANDBOOK.zh.md)。

## 1. 可以用的大模型

### 1.1 五个席位

模型栈有五个固定座位（`model-stack.ts` 的 `STACK_SEATS`）。座位不会自己变多，也不会自动下载任何权重。

| 席位 | 车道 | 怎么接通 | 「在岗」的条件 | 没接通时 |
| --- | --- | --- | --- | --- |
| 智谱 GLM-5.3 | reason | Z.AI 的 Chat Completions 接口；或一个确认过真的在提供 GLM 模型的本机服务（`GLM_LOCAL_URL`，默认 `http://127.0.0.1:8080`） | `.env` 里有 `ZAI_API_KEY`（或 `ZHIPU_API_KEY`、`GLM_API_KEY`） | 退到别的在岗席位 |
| DeepSeek V4 Flash | logs | `DEEPSEEK_API_KEY` 走 DeepSeek 官方接口；或本机 Ollama 里名称含 `deepseek` 的模型；或 `HF_TOKEN` 走 Hugging Face Router | 三者有其一 | 退到 GLM 或本机 Qwen |
| Qwen3.8-27B | light | 本机 Ollama 里名称含 `qwen3` 的模型 | Ollama 里有这样的模型 | 这一席空着 |
| Llama-Primus | primus | 本机 Ollama 里名称含 `primus` 的模型 | Ollama 里有这样的模型 | 退到别的席位 |
| Kimi K3 | reason | 没有接线 | 固定不在岗 | — |

说明：

- 「Qwen3.8-27B」是目标卡。本机装的是别的 Qwen3（例如 `qwen3:4b`）时，界面会如实写成「Qwen3 本机轻量」，并写明它不是 27B 目标卡。
- 名称里带 `uncensored`、`abliterated`、`heretic`、`unrestricted`、`jailbreak`、`nsfw`，或者带 `mythos` / `fable` 后面紧跟 `trace`（中间最多隔一个字符，例如 `mythos-trace`）的本机模型，会被列进排除名单，永远不会被选中回答。实测的那台机器上有两个这样的模型，其中一个本来会匹配 Qwen3 车道，被正确跳过。
- 同一席有多个本机候选时，默认取名称最长的那个。它通常是带量化后缀的具体版本，但也可能是最大的那个：测试机上 4B 和 30B 都在，默认选中的是 30B。想指定轻量席用哪一个，在 `.env` 里写 `ATHENA_LIGHT_MODEL=<ollama list 里显示的完整名字>`。只认 Ollama 里真有的、名称含 qwen3 的、不是未审查权重的模型，否则照旧按默认挑。
- 在对话里说「模型架构」，会列出这台电脑上每一席的真实状态。

### 1.2 车道：一句话交给哪一席

`pickLane` 只看防守侧的词：

| 句子里出现 | 车道 |
| --- | --- |
| 日志、SIEM、威胁情报、钓鱼分诊、告警堆积、长上下文 | logs |
| primus、安全问答、恶意软件家族、ctf 题解以外的概念 | primus |
| 轻量、本机小模型、qwen3 | light |
| 其他 | reason |

选席的实际顺序（`askDefender`）：

1. 找这条车道上在岗的席位；没有就先指向 GLM。
2. 车道是 reason，或指向的是 GLM：问 GLM。有回答就用。
3. 指向的席位走 DeepSeek 接口：问它。
4. 指向的席位走 HF Router：问它。
5. 指向的席位在本机 Ollama：问它。
6. 车道不是 reason：再问一次 GLM。
7. 最后问本机 Qwen 轻量席。
8. 都没有回答：如实说「模型栈现在没有在岗的席位」。

断路器按住对外调用的十分钟里，第 2、3、4、6 步被跳过，本机席位照常回答。

### 1.3 模型用在三个地方，权限各不相同

| 用途 | 用哪一席 | 模型能决定什么 |
| --- | --- | --- |
| 闲聊回答 | 上面的顺序，可能是托管席位 | 只决定说什么；回答先过 `vetReply`，再逐句过 `groundReply`，编出来的具体事实被删掉 |
| 给规则没认出的陈述提一个读法 | **只用本机 Ollama 席位**（`askLocalSeat`） | 只能从十一个固定类别里选；依据必须是原话里的字；仍要你回「确认」 |
| 注入判定 | 本机文本分类器，不是生成式模型 | 只输出「正常」或「注入」 |
| 安全审计的搜寻和验证 | **只用本机 Ollama 席位**（直接调 `/api/chat`，只要 JSON） | 只能引用给它看过的源码片段里的文件和行，引文要和原文对得上；结论只能是「待验证」或「驳回」，线索写成治理提案由人决定（见 [SECURITY-AUDIT.zh.md](SECURITY-AUDIT.zh.md)） |
| 基本功体检、接口限速、诱饵文件、账本备份 | **不用模型** | 全是确定性的代码；断网、没有模型时照常工作（见 [AI-ERA-BASICS.zh.md](AI-ERA-BASICS.zh.md)） |

落刀永远不由模型决定。模型不在时，防守判断照常进行（见第 3 节）。

### 1.4 注入分类器

- 模型：`Horizon-Labs/prompt-injection-guard-small`，文本分类，约 1.4 亿参数，Apache-2.0。下载的是量化 ONNX（约 268 MB）加分词器，共约 300 MB，在 CPU 上经 `@huggingface/transformers` 和 `onnxruntime-node` 运行。
- 第一次校准时下载到 `.cache/hf/`，之后从本机加载。
- 在八句冻结的留出集上，它比本机词表分数高才会换岗。实测是 8/8 对 7/8。
- Hub 上搜到的其他分类器只变成治理提案，不下载。

### 1.5 怎么加一个模型

- **本机模型**：装好 [Ollama](https://ollama.com)，拉一个名称里含 `qwen3` 的模型。推荐 `ollama pull qwen3:4b-instruct-2507-q4_K_M`（约 2.5 GB，评测用的就是它）。重新打开页面，第二行状态会显示它在岗。不需要改任何配置。
- **更大的本机模型**：`qwen3:30b-a3b-instruct-2507-q4_K_M` 约 18 GB，运行时要能整个放进内存或显存。在同一套评测句上它比 4B 多认对 1 条（28/30 对 27/30），但慢好几倍，闲置后第一次加载要 20 多秒。两个都装了的话，用 `ATHENA_LIGHT_MODEL` 选一个。
- **智谱 GLM-5.3**：在 `.env` 里加一行 `ZAI_API_KEY=你的密钥`，重启服务。
- **DeepSeek**：在 `.env` 里加 `DEEPSEEK_API_KEY=你的密钥`；模型名可用 `DEEPSEEK_MODEL` 改，默认 `deepseek-chat`。
- 密钥只放 `.env`。`.env` 已被 `.gitignore` 排除，不要提交。

## 2. 通信原理

```mermaid
flowchart LR
  page["页面<br/>浏览器或 Electron 窗口"]
  main["Electron 主进程"]
  server["Next.js 服务<br/>127.0.0.1:端口"]
  db[("SQLite 文件")]
  ollama["本机 Ollama<br/>127.0.0.1:11434"]
  zai["Z.AI 接口"]
  ds["DeepSeek 接口"]
  hfr["HF Router"]
  hub["Hugging Face Hub"]
  os["操作系统"]

  page -- "HTTP JSON，回环" --> server
  main -- "IPC：选画面、收起窗口" --- page
  main -- "GET /api/status 认身份" --> server
  server -- "Prisma，同进程" --> db
  server -- "HTTP，回环" --> ollama
  server -. "HTTPS，有密钥才发" .-> zai
  server -. "HTTPS，有密钥才发" .-> ds
  server -. "HTTPS，有令牌才发" .-> hfr
  server -. "HTTPS，下载分类器、查模型列表" .-> hub
  server -- "只读命令和文件" --> os
```

实线是每次运行都会有的；虚线是可选的、只在满足条件时才发生的对外连接。

### 2.1 页面和服务之间

页面只和本机的 Next.js 服务说话，协议是 HTTP，内容是 JSON，地址是回环地址。页面不加载任何外部脚本、字体或图片。

| 谁发 | 请求 | 什么时候 | 页面侧超时 |
| --- | --- | --- | --- |
| 对话页 | `POST /api/bot`，`{message, consent}` | 你每发一句话 | 45 秒 |
| 对话页 | `POST /api/bot`，`{watch: true}` | 打开 1.2 秒后一次，之后每 20 秒；页面不可见时停 | 15 秒 |
| 对话页 | `POST /api/bot`，`{message: "校准分类器", consent: false, quiet: true}` | 打开 0.8 秒后一次，之后每 10 分钟；杀开关按下时停 | — |
| 控制台 | 表单提交（Next 的 server action） | 点按钮：节拍、杀开关、跑一轮、回滚、批准、驳回 | — |
| 控制台 | `POST /api/tick` | 打开「连续节拍」后每 4 秒 | — |
| 架构页 | `POST /api/signals`，`{shape}` | 点三种形状的按钮；只分类，不执行 | — |
| 审计页 | `GET /api/audit/export` | 点「导出演示 JSON」 | — |

每个请求先过请求守卫（见手册 4.10）。

### 2.2 桌面壳内部

Electron 主进程和页面之间只有三条 IPC 通道，由 `preload.cjs` 暴露成 `window.athenaApp`：

| 通道 | 方向 | 作用 |
| --- | --- | --- |
| `athena-screens` | 页面 → 主进程 → 页面 | 列出可共享的屏幕和窗口，只返回编号和名称 |
| `athena-choose-screen` | 页面 → 主进程 | 记下你选的那一个 |
| `athena-close` | 页面 → 主进程 | 把窗口收起到托盘 |

主进程启动时先向 `GET /api/status` 发一次请求，确认端口上跑的真是 Athena：是就直接用；端口空着就自己拉起服务；端口上是别的程序就显示一页说明，而不是把它装进自己的窗口。页面的 `contextIsolation` 开、`nodeIntegration` 关、`sandbox` 开，新窗口一律拒绝。

### 2.3 服务和数据库之间

服务通过 Prisma 读写同一目录下的 SQLite 文件 `prisma/dev.db`。没有数据库服务器，没有网络连接。

### 2.4 服务和模型之间

| 对象 | 地址 | 内容 | 超时 |
| --- | --- | --- | --- |
| 本机 Ollama，查有哪些模型 | `GET http://127.0.0.1:11434/api/tags` | 无请求体 | 2.5 秒，结果缓存 30 秒 |
| 本机 Ollama，对话 | `POST http://127.0.0.1:11434/v1/chat/completions` | 系统提示、读数行、你的话 | 闲聊 40 秒；提读法 35 秒 |
| 本机 Ollama，安全审计 | `POST http://127.0.0.1:11434/api/chat`，`format: json`，温度 0，上下文 16,384 | 技能原文、架构摘要、本仓库的源码片段 | 每次 240 秒 |
| Z.AI | 依次尝试 `api.z.ai/api/paas/v4`、`api.z.ai/api/coding/paas/v4`、`open.bigmodel.cn/api/paas/v4` 的 `chat/completions` | 同上，带 `Authorization: Bearer` | 每个 40 秒 |
| 本机 GLM 服务（可选） | `GLM_LOCAL_URL` 的 `/v1/models`，确认列出了 GLM 模型后才发 `/v1/chat/completions` | 同上 | 2.5 秒和 20 秒 |
| DeepSeek | `POST https://api.deepseek.com/v1/chat/completions` | 同上 | 40 秒 |
| HF Router | `POST https://router.huggingface.co/v1/chat/completions` | 同上 | 40 秒 |
| Hugging Face Hub | 分类器文件；`/api/models?search=prompt-injection…`；GLM-5.2 的 `tokenizer_config.json` | 不含你的任何内容 | 查询 8 秒；卡片 15 秒 |

所有对话请求的参数相同：`temperature` 0.2，`max_tokens` 1024（提读法时是 0 和 160）。

### 2.5 服务和操作系统之间

全部是只读的，除了 Windows 上那一条防火墙规则。

| 系统 | 读什么 | 怎么读 |
| --- | --- | --- |
| Windows | 最近一分钟的失败登录 | `wevtutil` 读安全日志的 4625；读不到就读 NTLM 运行日志的 4022 |
| Windows | 计划任务、启动文件夹、本地账户 | `Get-ScheduledTask`、启动文件夹的文件列表、`Get-LocalUser` |
| Windows | 进程数、监听端口、内存、C 盘 | `Get-Process`、`Get-NetTCPConnection`、`Get-CimInstance` |
| Windows | **写**：阻断一个公网来源 | `New-NetFirewallRule`，30 分钟后 `Remove-NetFirewallRule`；只有以管理员身份运行时才写得成 |
| Linux | 失败登录、凭据变更 | 读 `/var/log/auth.log`（或 `/var/log/secure`）的尾部；读不到就用 `journalctl` |
| Linux | 计划任务 | `crontab -l`、`/etc/cron.d` 的文件名、`systemctl list-timers` |
| Linux | 自启动项、授权公钥 | 三个目录的文件名和变更时间；`~/.ssh/authorized_keys` 的修改时间 |
| Linux | 进程数、监听端口、内存、根分区 | `/proc`、`ss -ltnH`、`/proc/meminfo`、`df -Pk /` |
| 两者 | 有没有装 Semgrep、CodeQL | `semgrep --version`、`codeql --version` |
| 两者（只在你说「体检」、问到端口这一项，或运行 `npm run basics` 时） | 监听端口和各自的进程名 | Linux：`ss -ltnp`、`ss -lunp`；Windows：`Get-NetTCPConnection`、`Get-NetUDPEndpoint`、`Get-Process`。只留进程名，不留命令行 |
| 两者（同上） | 补丁状态 | Debian/Ubuntu：`apt list --upgradable`（读本机缓存，不联网）、`/var/log/dpkg.log`；Windows：`Get-HotFix`、更新代理的本机缓存、一个注册表项 |
| 两者（同上） | 远程登录的设置 | SSH 的 `sshd_config`；Windows 远程桌面的一个注册表值 |
| 两者（每次值守读数） | Athena 自己的诱饵文件 | 读文件算 sha256，只和布置时记下的比 |

日志原文匹配后即丢弃，只留数量、来源地址和账户名。crontab 的每条命令只留程序名和一段指纹，命令行本身不保留、不显示。

## 3. 大模型不在时怎么分析

先说结论：**防守判断从来不依赖大模型**。认出现象、选动作、评估、落刀、记账，全部是确定性的代码。大模型只多做两件事：给规则没认出的陈述提一个读法；回答闲聊。所以模型不在时，损失的只有这两件。

### 3.1 没有模型时照常工作的部分

| 能力 | 靠什么 |
| --- | --- |
| 拒绝进攻请求 | `dot-mind.ts` 里的规则 |
| 认出遥测并落刀 | `triage.ts` 的双线索规则，加 ARTEX 指纹 |
| 例行操作只询问 | `triage.ts` 的例行判定 |
| 范围扩张停在闸门 | 引擎和宪法 |
| 如实回答现状 | 读数和账本，不经过模型 |
| 本机断路器 | 本机读数加 `decideBreaker`，纯函数 |
| 看这台电脑 | 本机读数 |
| 评估、晋升、回滚、杀开关、治理、审计 | 引擎和 SQLite |
| 注入判定 | 本机词表；分类器已下载过则从本机加载 |
| ARTEX 对手画像 | 写在代码里的只读资料 |
| 防护剧本的四个站，门口的诱饵和记数 | 确定性的代码，不调用任何模型（见 [THREAT-PLAYBOOKS.zh.md](THREAT-PLAYBOOKS.zh.md)） |

### 3.2 几种情形

| 情形 | 会怎样 |
| --- | --- |
| 没有网络，本机有 Ollama 模型 | 和平时几乎一样。本机席位既回答闲聊，也给陈述提读法。分类器已下载过就继续用。 |
| 没有网络，本机也没有模型 | 规则认得的遥测照常落刀。规则认不出的陈述得不到读法，会被当作闲聊，而闲聊会如实回答「模型栈现在没有在岗的席位……说你看到的现象，规则照样会处理」。 |
| 有网络，没有任何密钥，本机有模型 | 全部由本机席位完成，没有任何一句话离开这台电脑。 |
| 本机模型闲置后被卸载，第一次要重新加载 | 规则认得的照常落刀。规则认不出的那句最多等 35 秒；等不到就回「本机模型还在加载，这一句没来得及读……」，再说一次就好。 |
| 托管接口超时或报错 | 按 1.2 的顺序往下退，最后退到本机席位。 |
| 断路器按住了对外调用 | 十分钟内不问托管席位；本机席位照常。 |
| 分类器下载失败 | 本机词表留在岗上，校准结果里写明加载失败。 |
| 模型回答了「没事、安全、稳定」 | 回答被丢弃，换成读数。 |
| 模型拒绝回答，或回答里出现进攻内容 | 回答被丢弃，换成一句说明：模型没有接，如果是在说自己看到的现象请直接说。 |

断网但本机有模型的情形是按代码路径写的；「完全拔网线」这一条没有单独实测。

### 3.3 没有模型时，规则是怎么「分析」的

1. 先过拒绝闸。
2. 看这句话是不是只在提问。是就不执行任何东西。
3. 逐条试双线索规则：每条规则要求几组线索**全部**命中，例如「邮箱 / 邮件」加「转发 / 收件规则」。命中第一条就定下政策形状和模块。
4. 看这句话像不像例行操作。像就只询问。
5. 模块决定动作，`reviewCall` 确认它在十五个动作之内。
6. 引擎用冻结留出集和预算评估，通过就记成一版抗体，不通过就写明原因。

规则的弱点也要说清：它只认写规则时想到的说法。在一套没见过的说法上，只靠规则只认出了 30 条里的 2 条；加上本机 4B 模型提读法后是 25 条（修过路由后复测：4B 27 条，30B 28 条，这两次不是干净的测量）。在两套由独立作者写的新题上，修正前（终测集二）4B 18 条、30B 20 条；修正后（终测集三）4B 26 条、30B 27 条，都是冻结后只跑一次。两套新题、两个模型的每一次运行里，规则单独处理的都是 10 条，其余靠模型。所以想让它在断网时也好用，就在本机装一个模型。

## 4. 哪些数据会离开这台电脑

| 去向 | 什么时候 | 发出去的内容 | 不会发的 |
| --- | --- | --- | --- |
| 托管模型接口（Z.AI、DeepSeek、HF Router） | 你配了对应的密钥；断路器没有按住；而且这句话走的是「闲聊」这条路 | 固定的系统提示；一行读数（杀开关状态、适应度、待决治理条数、在岗的注入守卫名、断路器的几个**数量**，以及三项「没有读数」）；你这句话的前 400 个字符 | 文件、日志原文、主机名、来源地址、账户名、审计账本、对话历史 |
| Hugging Face Hub | 第一次校准分类器时下载权重；每次真正校准时查一次模型列表；第一次打开页面或问到智谱 GLM 时取一次 GLM-5.2 仓库里的配置文件 `tokenizer_config.json` | 文件下载请求和一条固定的搜索语句 | 你的任何内容 |
| Semgrep 的规则库 | 你装了 Semgrep 并且说了「审计本仓库」 | 由 Semgrep 自己决定；Athena 传给它的只有规则集名称和两个源码目录 | — |

需要注意的一点：**哪些话算「闲聊」**。被拒绝的、规则认出的、问现状的、本机模型已经给出读法的，都不会发给托管接口。但如果一句话规则没认出、本机模型也没给读法（或本机没有模型），它会作为闲聊交给在岗的席位——你配了托管密钥的话，那就是发到托管接口。不想让任何一句话离开这台电脑，就不要配托管密钥，只用本机 Ollama。

Athena 自己没有任何统计或上报代码。`npm run dev` 和桌面壳启动服务时都会把 Next.js 的匿名使用统计关掉（`NEXT_TELEMETRY_DISABLED=1`），除非你自己设成别的值。Semgrep 自己的统计设置不归 Athena 管，本文没有验证。

## 5. 哪些数据留在本机

| 位置 | 内容 | 怎么清掉 |
| --- | --- | --- |
| `prisma/dev.db` | 演示租户、二十二个模块的状态、读数、抗体、治理提案、审计账本。审计里有你说过的话（每条最多 240 个字符；闲聊和被拒绝的话不记）、模型读法的依据、断路器命中的类别和数量 | 停掉服务，删掉这个文件，再跑 `npm run setup` |
| `.cache/athena-guard.json` | 在岗的注入守卫和最近一次校准的成绩 | 删掉即可，下次校准重建 |
| `.cache/hf/` | 分类器权重 | 删掉即可，下次校准重新下载 |
| `.cache/glm-5.2/` | GLM-5.2 仓库里的一个配置文件和一段说明；如果你手动跑过 `npm run glm:install`，还有权重 | 删掉即可 |
| `.cache/security-audit/<仓库名>/run-N/` | 每一轮安全审计的覆盖台账、结构化记录和报告 | 删掉即可；控制台的「安全审计」页随之清空 |
| 状态目录里新增的五样 | `canary.json` 和 `canary/`（诱饵文件和它们的清单）、`watch-beats.json`（每小时的值守次数）、`patch-pending.json`（每个更新从哪一刻开始等待）、`unseen-notices.json`（值守发现、页面还没显示过的事，只有类别、时间和名字） | 值守次数、等待起点和待说的事删掉即可，下次读数时重建。诱饵文件要重来，运行 `npm run basics -- canary reset`：只删清单而留下诱饵文件，会被当成触发 |
| 状态目录里的 `door-watch.json` | 门口的记录：最近十四天每天的请求数和诱饵请求数、四种迹象各自的次数和最后出现的时间（以及当时是回应了还是只记了数）、这次安装专属的假凭据。没有对方发来的路径、地址或用户代理 | 删掉即可；下次启动会换一串新的假凭据 |
| `ATHENA_BACKUP_DIR` 指向的文件夹 | 账本的快照和清单。没设口令时不加密，里面有你对 Athena 说过的话 | 你自己管理；Athena 只清掉它自己最旧的快照 |
| 状态目录：Windows 是 `%LOCALAPPDATA%\athena\`，Linux 是 `~/.local/state/athena/` | `breaker-baseline.json`（计划任务名的基线）、`breaker-seen.json`（已经报过的事）、`breaker.json`（写过的防火墙规则和到期时间） | 删掉即可；下一次读数重新建基线 |
| 浏览器或桌面壳的本地存储，键名 `athena-bots-v1` | 左栏的会话和每个会话最近 80 条对话 | 在界面上删掉会话，或清浏览器的站点数据 |
| `.env` | 数据库路径和你填的密钥 | 自己管理，不要提交 |

## 6. 永远不读的东西

- 剪贴板和键盘。
- 文件内容。例外只有两处，而且只取数量和名字：认证日志里匹配到的行、crontab 里的命令。体检时还会读 `.env` 里密钥的名字和文件权限，在构建产物和源码里找密钥形状的字符串，读 SSH 的配置文件；密钥的值只在内存里比对，不保存、不显示。另外，你要求安全审计时，Athena 会只读地读本仓库自己的源码，片段只发给本机模型；别的目录不读。防护剧本的检测一站回放时，会读系统登录日志里 sshd 的行和网页服务器的访问日志，只用来数次数，不保存其中任何一行；侦察一站看网站目录、私钥文件夹和用户目录时，只读文件名、修改时间和权限。
- 进程的命令行参数。只读进程名。
- 屏幕和摄像头画面不离开页面：在页面里缩成 96×54 的小图，只算亮度、红色占比和变化量。麦克风只算音量，不转文字。
- 局域网里的其他机器。Athena 不扫描任何东西。
