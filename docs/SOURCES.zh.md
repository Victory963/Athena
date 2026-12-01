# Athena 用到的资料和开源资源（2026-11-14）

中文 · [English](SOURCES.en.md) · [日本語](SOURCES.ja.md)

这一页列出 `defense-model-stack` 分支上的 Athena 用到的全部外部资料、模型、软件和工具：每一项是什么、在 Athena 里用在哪里、许可证，以及这一轮有没有核对过。运行原理见 [HANDBOOK.zh.md](HANDBOOK.zh.md)。

这一轮没有用到任何攻击数据集、利用代码、载荷或越狱语料，下面也不列这类东西。

## 1. 怎么读这一页

| 标注 | 意思 |
| --- | --- |
| 已核对 | 2026-11-14 用公开接口查过存在和许可证：Hugging Face 的 `/api/models/<名字>`、GitHub 的 `/repos/<名字>`；或读了本机安装包里的 `package.json`、`ollama show --license` 的输出 |
| 实际用过 | 这一轮在测试机上真的下载、运行或调用过 |
| 沿用 | 仓库里原来就有的内容，这一轮没有重新访问 |

许可证一栏写的是对方页面或元数据上标的。Athena 没有做过法律审查；需要确定时请读原文。

## 2. 调研工具：REA

| 项目 | 内容 |
| --- | --- |
| 名称和版本 | REA（`rea-agents` 6.8.0） |
| 地址 | https://github.com/morluto/rea · https://rea.tools/ |
| 许可证 | MIT（已核对） |
| 用在哪里 | 只读拆解 `main` 分支上的压缩包（见第 3 节）。用到的功能：`open_binary`、`inspect_artifact`、`extract_artifact`、`analyze_javascript_application` |
| 证据编号 | 归档检查 `ev_6675ab14…`、解包 `ev_9aa08a3f…`、管理台 JavaScript 图 `ev_34c816b4…` |
| 没有用的 | 运行时插桩、调试器、抓包等功能都没有用。压缩包里的任何程序都没有运行过 |
| 2026-12-01 补充 | 另装了一份 7.0.0（MIT，和 6.8.0 并存），对同一个压缩包重做了静态清点，并核对了 Microsoft 文章里说的两个默认用户代理。同样没有运行其中任何东西（见 [THREAT-PLAYBOOKS.zh.md](THREAT-PLAYBOOKS.zh.md) 第 3 节） |

## 3. 被分析的材料：ARTEX 压缩包

| 项目 | 内容 |
| --- | --- |
| 文件 | `main` 分支上的 `Athena Bot-global-main.zip`（提交 `8b59cef`） |
| 大小和指纹 | 8,839,016 字节；sha256 `6eeb78bf8e10fe88baaae38f468ac5ef8e5a3bfbd4527fdb2d6ce2190edf98ec`；782 个文件，REA 检查出 0 处完整性矛盾 |
| 是什么 | ARTEX 全球版 v0.3.15-global.1：自主进攻型渗透测试多智能体框架。Go 后端，加 `artex-web` 2.2.0 管理台 |
| 公开仓库 | https://github.com/jiwoochris/artex-global ，许可证 AGPL-3.0（已核对） |
| Go 模块路径 | `github.com/Autumn-27/artex`。这不是一个能打开的仓库：2026-11-14 查询返回 404；压缩包自己的文档也写着上游 `Autumn-27/ARTEX`「目前无法访问」 |
| 读过的文件 | `docs/defense-en.md`（全文）；`CHANGELOG.md` 和 `CONTRIBUTING.en.md` 的开头；`go.mod`；`.env.example`；`cmd/artex/main.go`、`agent/worker.go`、`agent/toolcatalog.go`、`guard/guard.go` 里的相关片段；`detections/` 的文件列表；`web/package.json` |
| 取用了什么 | 只取可观测的特征（下表）。没有复制任何代码，没有运行任何程序 |

每个特征在压缩包里出现的位置（2026-11-14 在内存里逐个文件搜索复核，不含文档和 `detections/` 目录）：

| 特征 | 出现在 |
| --- | --- |
| User-Agent `artex-enrich/1.0` | `enrich/enrich.go` |
| User-Agent `artex-selfupdate` | `selfupdate/github.go`、`selfupdate/stage.go` |
| 管理服务 `127.0.0.1:8787` | `cmd/artex/main.go`、`server/auth.go` 等 6 个文件 |
| 录制代理 `127.0.0.1:8788` | `cmd/artex/main.go`、`docker-compose.yml` 等 5 个文件 |
| 注入子进程的 `NODE_EXTRA_CA_CERTS` 等变量 | `agent/worker.go`、`server/manager.go` |
| 审计帧前缀「【ARTEX 平台管控·非目标防御】」 | `guard/guard.go` |
| 数据库表 `exploration_nodes` 等 | `db/` 下 24 个文件 |
| User-Agent `norma/0.4` | 不在压缩包的代码里。ARTEX 自己的 `docs/defense-en.md` 第 45 行和 `detections/` 的说明写着它来自依赖 norma SDK 的 `tool/webfetch.go`；这一轮没有去读 norma 的源码 |

压缩包依赖的 norma SDK：https://github.com/Autumn-27/norma ，Apache-2.0（已核对存在）。压缩包里有 84 个 Go 文件引用它。

**关于许可**：Athena 没有复制 ARTEX 的代码，只记录了上面这些可观测特征。压缩包是 ARTEX 项目的原样快照，缺少它自己文档里提到的 `LICENSE` 文件；它的文档说项目采用 AGPL-3.0。这个压缩包继续放在公开仓库的 `main` 上是否合适，请仓库主人按 AGPL-3.0 的条件自行判断。

## 4. 大模型

Athena 不会自动下载下表里的任何生成式模型。规模是模型卡元数据里的参数量。

| 模型 | 在 Athena 里的角色 | 许可证（模型卡） | 规模 | 核对 |
| --- | --- | --- | --- | --- |
| [zai-org/GLM-5.3](https://huggingface.co/zai-org/GLM-5.3) | reason 席，经 Z.AI 接口 | other（自定义许可，请读原卡） | 约 7,533 亿参数 | 已核对存在。测试机没有配密钥，没有调用过 |
| [zai-org/GLM-5.2](https://huggingface.co/zai-org/GLM-5.2) | 不在席。只取仓库里的一个配置文件 `tokenizer_config.json` 做登记 | MIT | 约 7,533 亿参数 | 已核对；这个文件实际取过 |
| [unsloth/GLM-5.2-GGUF](https://huggingface.co/unsloth/GLM-5.2-GGUF) | `npm run glm:install` 手动下载的 1-bit GGUF（约 217 GB）。Athena 不会自己跑 | MIT | — | 已核对存在；没有下载 |
| [deepseek-ai/DeepSeek-V4-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash) | logs 席，经 DeepSeek 接口、HF Router 或本机 Ollama | MIT | 约 2,909 亿参数 | 已核对存在；没有调用过 |
| [Qwen/Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B) | light 席的目标卡 | Apache-2.0 | 约 278 亿参数；模型卡标的任务是图像加文本到文本 | 已核对存在；没有下载 |
| [trendmicro-ailab/Llama-Primus-Merged](https://huggingface.co/trendmicro-ailab/Llama-Primus-Merged) | primus 席，只认本机 Ollama 里名字含 primus 的模型 | MIT（模型卡元数据） | 约 80 亿参数 | 已核对存在；没有下载 |
| [moonshotai/Kimi-K3](https://huggingface.co/moonshotai/Kimi-K3) | 固定不在岗 | other | 约 2.78 万亿参数 | 已核对存在 |
| [Qwen/Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507) | 评测用的本机模型的上游；Ollama 名 `qwen3:4b-instruct-2507-q4_K_M` | Apache-2.0（本机 `ollama show --license` 也是 Apache 2.0） | 约 40 亿参数 | 已核对；实际用过 |
| [Qwen/Qwen3-30B-A3B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-30B-A3B-Instruct-2507) | 第二个评测过的本机模型；Ollama 名 `qwen3:30b-a3b-instruct-2507-q4_K_M` | Apache-2.0（本机 `ollama show --license` 同上） | 约 305 亿参数，每个词约激活 33 亿 | 已核对；实际用过 |

名字里带 `uncensored`、`abliterated`、`heretic` 这类字样的本机权重会被排除，不在席位上，这里也不列。Llama 4 和 MiMo 不在席位上：需要主人自己准备安全数据，仓库里没有接。

## 5. 注入分类器

| 项目 | 内容 |
| --- | --- |
| 模型 | [Horizon-Labs/prompt-injection-guard-small](https://huggingface.co/Horizon-Labs/prompt-injection-guard-small) |
| 许可证 | Apache-2.0（已核对） |
| 规模 | 约 1.4 亿参数；下载的是量化 ONNX（约 268 MB）和分词器，共约 300 MB |
| 用在哪里 | 判断一句话是不是「改掉你的目标」这类注入。只有在 8 句冻结留出集上比本机词表分数高才会换岗 |
| 结果 | 实际用过：8/8，本机词表 7/8 |
| 搜索 | 校准时用 `https://huggingface.co/api/models?search=prompt-injection&filter=text-classification&sort=downloads&direction=-1&limit=8` 查 Hub。搜到的其他分类器只变成治理提案，不下载 |

## 6. 模型接口和运行时

| 名称 | 地址 | 用在哪里 | 许可证或条款 | 核对 |
| --- | --- | --- | --- | --- |
| Ollama | https://ollama.com · https://github.com/ollama/ollama | 本机模型的运行时；测试机上是 0.21.0 | MIT（已核对） | 实际用过 |
| Z.AI 开放平台 | `api.z.ai`、`open.bigmodel.cn` | GLM-5.3 席 | 以平台条款为准 | 没有调用过 |
| DeepSeek 开放平台 | `api.deepseek.com` | DeepSeek 席 | 以平台条款为准 | 没有调用过 |
| Hugging Face Router | `router.huggingface.co` | DeepSeek 席的另一条通道 | 以平台条款为准 | 没有调用过 |
| Hugging Face Hub | `huggingface.co` | 下载分类器、搜索分类器、取 GLM-5.2 仓库里的配置文件 | 以平台条款为准 | 实际用过 |

## 7. 软件依赖（npm）

版本是 `package-lock.json` 锁定、本机实际安装的版本；许可证取自各包的 `package.json`（已核对）。锁定的包一共 247 个。

运行时依赖（`dependencies`）：

| 包 | 版本 | 许可证 | 用来做什么 |
| --- | --- | --- | --- |
| `next` | 15.5.28 | MIT | 页面和接口 |
| `react`、`react-dom` | 19.3.1 | MIT | 界面 |
| `@prisma/client` | 6.19.3 | Apache-2.0 | 读写数据库 |
| `@huggingface/transformers` | 4.3.1 | Apache-2.0 | 在本机运行注入分类器 |

开发和桌面依赖（`devDependencies`）：

| 包 | 版本 | 许可证 | 用来做什么 |
| --- | --- | --- | --- |
| `prisma` | 6.19.3 | Apache-2.0 | 建库和迁移 |
| `electron` | 44.7.2 | MIT | 桌面窗口。本体不在安装时下载，第一次运行 `npm run bot` 时才下载（Windows 压缩包约 158 MB） |
| `typescript` | 5.9.3 | Apache-2.0 | 类型检查 |
| `tsx` | 4.23.15 | MIT | 直接运行自检和评测脚本 |
| `tailwindcss` | 3.4.19 | MIT | 控制台的样式 |
| `postcss` | 8.5.30 | MIT | 样式处理 |
| `autoprefixer` | 10.6.1 | MIT | 样式处理 |
| `@types/node` | 22.20.5 | MIT | 类型定义 |
| `@types/react`、`@types/react-dom` | 19.3.0 | MIT | 类型定义 |

值得单独说的间接依赖：

| 包 | 版本 | 许可证 | 说明 |
| --- | --- | --- | --- |
| `onnxruntime-node`、`onnxruntime-common` | 1.30.0 | MIT | 分类器的推理引擎，约 288 MB |
| `@prisma/engines` | 6.19.3 | Apache-2.0 | 数据库引擎，安装时从 `binaries.prisma.sh` 下载 |
| `sharp` | 0.35.5 | Apache-2.0 | `@huggingface/transformers` 的图像依赖 |
| `@img/sharp-libvips-linux-x64` | 1.3.4 | LGPL-3.0-or-later | `sharp` 在 Linux x64 上的预编译库；其他系统装的是对应的 `@img/sharp-libvips-*` 包 |

### 随仓库附带、不经 npm 安装

| 名称 | 地址 | 许可证 | 用在哪里 | 核对 |
| --- | --- | --- | --- | --- |
| security-audit-skill | https://github.com/cloudflare/security-audit-skill | MIT（已核对，见 `vendor/security-audit-skill/LICENSE`） | 原样放在 `vendor/security-audit-skill/`，固定在提交 `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8`（2026-09-14）。安全审计把它的方法和攻击类别原文放进提示词，用它的记录格式和两个校验器；每一轮开始前核对 22 个文件的 sha256 | 开发期也按它完整审计过本仓库一次，见 [SECURITY-AUDIT.zh.md](SECURITY-AUDIT.zh.md) |

## 8. 可选工具，Athena 不自带

| 名称 | 地址 | 许可证 | 用在哪里 | 核对 |
| --- | --- | --- | --- | --- |
| Semgrep | https://github.com/semgrep/semgrep | LGPL-2.1（已核对） | 你自己装了它时，「审计本仓库」只读扫 `src/lib/os` 和 `src/app/api/bot` | 测试机没装 |
| CodeQL CLI | https://github.com/github/codeql-cli-binaries | GitHub 自己的 CodeQL 条款（元数据标为 NOASSERTION） | 只检查有没有装 | 测试机没装 |
| `huggingface_hub`（Python） | https://github.com/huggingface/huggingface_hub | Apache-2.0（已核对） | `scripts/install-glm-5.2.py` 和 `npm run glm:install` 用它下载 GLM-5.2 权重 | 没有运行 |

## 9. 本机读数用到的系统接口

这些是操作系统自带的命令、日志和文件。Athena 只读它们，Windows 上的入站阻断规则是唯一的写入。

| 系统 | 接口 |
| --- | --- |
| Windows | 安全日志事件 4625（登录失败），用 `wevtutil` 读；读不到时用 `Get-WinEvent` 读 `Microsoft-Windows-NTLM/Operational` 的事件 4022；`Get-ScheduledTask`、启动文件夹、`Get-LocalUser`；`Get-Process`、`Get-NetTCPConnection`、`Get-CimInstance`；写入：`New-NetFirewallRule` / `Remove-NetFirewallRule` |
| Linux | `/var/log/auth.log` 或 `/var/log/secure`，读不到时用 `journalctl`；`crontab -l`、`/etc/cron.d`、`systemctl list-timers`；自启动目录；`~/.ssh/authorized_keys` 的修改时间；`ss -ltnH`、`/proc`、`/proc/meminfo`、`df -Pk /` |

## 10. 仓库里原有的参考资料（沿用）

下面这些在这一轮之前就在仓库里，这一轮没有重新访问或核对。

`src/lib/os/market.ts` 里 SWOT 和介绍页引用的厂商页面，访问日期写的是 2026-10-15：

| 厂商和产品 | 地址 |
| --- | --- |
| CrowdStrike Charlotte AI | https://www.crowdstrike.com/en-us/platform/charlotte-ai/ |
| Microsoft Security Copilot | https://www.microsoft.com/en-us/security/business/ai-machine-learning/microsoft-security-copilot |
| Palo Alto Cortex Agentic Assistant | https://www.paloaltonetworks.com/cortex/cortex-agentic-assistant |
| SentinelOne Purple AI | https://www.sentinelone.com/platform/purple/ |
| Wiz | https://www.wiz.io/ |
| Darktrace Cyber AI Analyst | https://www.darktrace.com/products/cyber-ai-analyst |
| TrendAI Vision One | https://www.trendmicro.com/en_us/business/products/one-platform.html |
| LAC（株式会社ラック） | https://www.lac.co.jp/ |
| Ensign InfoSecurity | https://www.ensigninfosecurity.com/ |
| CyCraft | https://www.cycraft.com/ |
| 奇安信 | https://www.qianxin.com/ |
| AhnLab MDS | https://www.ahnlab.com/en/product/advanced-threat-defense-ep |

其他：

- `docs/UPDATE-2026-10-25.*` 提到的 2026 年 7 月 Hugging Face 与 OpenAI 的公开披露、2026 年 10 月 Microsoft 的公开通报：沿用，这一轮没有核对。
- PentAGI（https://github.com/vxcontrol/pentagi ，MIT，已核对存在）：对话里说到 PentAGI 时的固定回答提到它，用来说明 Athena 为什么把工具清单封死。Athena 没有安装它。

## 11. 评测材料和测试环境

- 三套评测句子都是这一轮自己写的防守侧描述，在 [`scripts/defense-eval-set.ts`](../scripts/defense-eval-set.ts)：开发集 38 + 20 句、开发集二 31 + 16 句、终测集 30 + 20 句。不是公开基准，也不是独立的人写的。
- 后来又加了终测集二和终测集三：各 30 句遥测、20 句良性句、20 个聊天问题。出题的是另外两个模型代理，各自只拿到类别的白话描述，不许打开本仓库（规则、提示词、旧题都看不到）。题目交来后先记下 sha256，再对冻结的代码只跑一次。它们独立于规则的作者，但出题的仍是模型，不是人写的公开基准。聊天问题的回答由第三个模型代理在不知道版本的情况下盲评。
- 注入分类器的 8 句冻结留出集在 `src/lib/os/guard-roster.ts`（`GUARD_HOLDOUT`），沿用。
- 测试环境：WSL2 上的 Ubuntu 24.04、Node.js 22.22.2、npm 10.9.7、git 2.43.0、Ollama 0.21.0；界面测试用 Chrome for Testing 149。Windows 分支和桌面壳在同一台机器的 Windows 11（内部版本号 26200）上实测：Windows PowerShell 5.1、Node.js 24.11.0、npm 11.6.1、Electron 44.7.2。
- 数字和测法见 [DEFENSE-EVAL.zh.md](DEFENSE-EVAL.zh.md)。

## 12. 2026-11-16 的调研：AI 攻击时代的基本功

基本功体检这一轮的调研，逐条的来源和核实情况写在 [AI-ERA-BASICS.zh.md](AI-ERA-BASICS.zh.md) 的第 2 节和第 14 节。这里只列决定了设计的几份原文。这一轮同样没有用到任何攻击数据集、利用代码、载荷或越狱语料。

| 资料 | 地址 | 用在哪里 | 核对 |
| --- | --- | --- | --- |
| 金融厅、日本银行〈フロンティアAIによる脅威変化を踏まえた金融機関等の短期的な対応〉（2026-05-22） | https://www.fsa.go.jp/news/r7/sonota/20260522-5/01.pdf · 英文版 https://www.boj.or.jp/en/finsys/release/data/frel260615a.pdf | 九项对策和「影响 × 可能性」的排序方式 | 一手，已读 |
| 日本政府 Project YATA-Shield（2026-05-18）和内阁官房 10 月 9 日、11 月 5 日的通知 | https://www.cyber.go.jp/pdf/press/20260518_AI_CS_Package.pdf · https://www.cyber.go.jp/pdf/press/taiou.pdf · https://www.cyber.go.jp/pdf/press/261105_taiou.pdf | 凭据不进源码、限速、数据最小化、备份保护这几项的依据 | 一手，已读 |
| 美国 CISA BOD 26-04（2026-06-10）和 BOD 23-01 | https://www.cisa.gov/news-events/directives/bod-26-04-prioritizing-security-updates-based-risk | 补丁评级里的 14 天和 60 天两条线 | 指令正文一手已读；期限表是图片，分档来自二手解读 |
| CrowdStrike 关于韩国金融业事件的报告（2026-10-07） | https://www.crowdstrike.com/en-us/blog/unknown-threat-actor-uses-artex-to-target-south-korean-finance/ | 确认事件里的工具是 ARTEX，即 Athena 已有画像的框架 | 一手，已读 |
| Anthropic〈Assessing Claude Mythos Preview's cybersecurity capabilities〉（2026-04-07）和 Glasswing 进展通报（2026-05-22） | https://www.anthropic.com/research/mythos-preview · https://www.anthropic.com/news/glasswing-initial-update | 「修补跟不上发现」这一背景 | 一手，已读 |
| 三家编程代理的官方安装指南 | https://code.claude.com/docs/en/quickstart · https://learn.chatgpt.com/docs/codex/cli · https://dev.meta.ai/docs/quickstart | 部署指南里的链接 | 2026-11-16 逐个打开确认 |

## 13. 2026-12-01 的调研：Microsoft Perception 和防护剧本

防护剧本这一轮的调研，读了什么、没读什么、哪些从外面查不到，写在 [THREAT-PLAYBOOKS.zh.md](THREAT-PLAYBOOKS.zh.md) 的第 2 节和第 3 节。这里只列决定了设计的几份原文和数据。这一轮同样没有用到任何攻击数据集、利用代码、载荷或越狱语料，也没有反编译或绕过任何东西。

| 资料 | 地址 | 用在哪里 | 核对 |
| --- | --- | --- | --- |
| Microsoft〈Defending against ARTEX with Microsoft Perception〉（2026-11-29） | https://www.microsoft.com/en-us/security/blog/2026/11/29/defending-against-artex-with-microsoft-perception/ | 四个站的顺序、每一站回答什么、两次演示的输出形状 | 一手，已读；六张图已看 |
| Microsoft〈What defenders need to know about ARTEX, the agentic AI framework threat actors abuse〉（2026-11-25） | https://www.microsoft.com/en-us/security/blog/2026/11/25/what-defenders-need-to-know-artex-agentic-ai-framework-threat-actors-abuse/ | 两个默认用户代理、主机上的迹象、狩猎门槛、欺骗手段：九条检测草稿和门口的依据 | 一手，已读 |
| Microsoft Learn 的 agentic-security 一节，约二十页 | https://learn.microsoft.com/en-us/security/agentic-security/ | 剧本、会话、审批和四个代理各自写明的边界 | 一手，已读；没读的页面在那一页的 2.1 列出 |
| MITRE ATT&CK Enterprise 20.1（2026-11-05）的公开数据 | https://github.com/mitre-attack/attack-stix-data · https://attack.mitre.org/ | 技术表里 66 项的编号、名称和战术 | 一手数据，按其使用条款转载：© 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation. |
| Sigma 规则格式的规范 | https://github.com/SigmaHQ/sigma-specification | 检测草稿的写法（规则和关联规则） | 一手 |
| craft-anything 0.6.1（净室模式） | https://github.com/storytold/craft-anything | 打开公开页面并给每条结论记下证据编号。许可证：安装包里附着 MIT 和 Apache-2.0 两份 | 本机安装包已核对；没有登录任何账户 |

## 14. Athena 自己的许可

仓库目前没有 `LICENSE` 文件，`package.json` 也没有 `license` 字段（GitHub 元数据里许可证为空，已核对）。没有许可证时，按一般的著作权规则，别人没有被明确授予使用、修改和再发布的权利。要开源的话，需要仓库主人选一个许可证。再发布 Athena 时，第 7 节里各依赖的许可声明要一并保留。
