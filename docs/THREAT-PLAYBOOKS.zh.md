# 防护剧本：一份威胁报告进，四个回答出（2026-12-01）

中文 · [English](THREAT-PLAYBOOKS.en.md) · [日本語](THREAT-PLAYBOOKS.ja.md)

这一页做两件事。第一，把 Microsoft 在 2026 年 11 月公开的两篇文章和 Microsoft Perception 的公开文档读一遍，说清楚它的架构、功能和边界里哪些是查得到的，哪些从外面查不到。第二，说明 Athena 照着这些公开描述新增了什么、怎么做的、怎么测的。

新增的是两样东西。一样叫**防护剧本**：给一份威胁报告，Athena 依次回答四个问题：对方做了什么、我暴露吗、我看得见吗、先修什么。另一样在 **Athena 自己的门口**：诱饵地址、慢回、假凭据，以及认得出攻击框架默认的用户代理和成批试路径的样子。另外还有一个不用报告的剧本，把值守报过的一件事放回前后文里看。

边界和以前一样。十五个已签名动作不变，没有第十六个；没有引入任何进攻工具；不连接、不探测别的机器；每一站都只读。Athena 是独立的开源项目，和 Microsoft 没有关系，没有使用 Microsoft 的任何代码、提示词、页面文字或标识。

如果你只想用，直接看第 5 节。调研的日期是 2026-12-01；功能和测试两部分按 2026-12-02 的代码逐条核对过。

## 1. 起因：两篇文章，和一份把它们合在一起的解读

- **文章 B，2026-11-25**：Microsoft Threat Intelligence 的〈What defenders need to know about ARTEX, the agentic AI framework threat actors abuse〉。讲 ARTEX 是什么、谁在用、防守方能看到什么、该怎么办。
- **文章 A，2026-11-29**：Microsoft 安全研究团队的〈Defending against ARTEX with Microsoft Perception〉。用 Microsoft Perception 把两份关于 ARTEX 的威胁报告各跑了一遍，展示「一份报告进，暴露结论、待审的检测、排好序的修复出」。
- 这次工作的起点是一份中文解读，它把两篇合成了一篇。实际上两次演示只在文章 A 里；ARTEX 的背景、两个默认用户代理、主机上的迹象、欺骗手段、缓解清单和 Defender 的告警名都在文章 B 里。下面分开引用。

文章 B 里防守方用得上的内容：

- ARTEX 在 2026 年 7 月作为 AI 渗透测试框架公开发布，10 月源码下架，分叉还在流传。它按目标做规划，由带着真实命令行和工具的执行端去做。默认情况下它「does not take any measures to obfuscate its malicious activity」。
- 文章点名了六个行为人：Storm-0940、Storm-3358、Onyx Sleet、Pearl Sleet、Crystal Typhoon、Salt Typhoon。给出的数字：一次密码喷洒里超过 151,000 次登录失败，峰值每分钟 2,900 次；几起入侵里不到三小时拿到特权；从搜到公开仓库里的密钥到读出密钥库里的数据，五分钟。
- 两个默认用户代理：`artex-enrich/*` 和 `norma/*`。文章自己说，对方会换来源地址和用户代理，所以只凭它们不够；curl、Wget、python-requests 这类工具的默认值在正当的自动化里很常见。
- 靠得住的是行为：机器速度的突发、同一手法换着花样重试、几条攻击链并行、被遏制之后换一条路再来。
- 主机上的迹象：网页服务器进程启动命令行；网站目录或上传目录里新出现或被改写的脚本文件；名字递增的短命网页后门；短时间里连读 `/etc/shadow`、`.env`、配置文件、私钥和云凭据文件；向 webhook 或文件共享服务的出站请求。
- 文章描述了几条狩猎的门槛（这里只记门槛，没有抄查询）：网页服务器进程 5 分钟内运行 10 条不同的命令；10 分钟内 3 个以上脚本文件被写进网站目录；10 分钟内碰了 3 种以上放密钥的文件；同一个来源一分钟内请求 100 个以上不同路径、其中 50 个以上是客户端错误；同一个身份一小时内先加凭据、又被赋予角色。
- 欺骗手段：蜜罐、诱饵、焦油坑（tarpit）、假胜利（fake win）、蜜标（honeytoken）。Microsoft 说在它的测试里，这些减少了到达真实资产的攻击流量，并且给出高置信度的信号。
- 文末列了 30 个 MITRE ATT&CK 技术编号。

文章 A 的两次演示见 2.6。

## 2. 调研：Microsoft Perception 公开了什么

### 2.1 读了哪些，没读哪些

| 材料 | 状态 |
| --- | --- |
| 文章 A、文章 B | 读了全文 |
| Microsoft Learn 的 agentic-security 一节：概览、代理、剧本、应用卡片、概念、会话、会话详情、监督、对话、代理分类、Recon Agent 及其设置、Threat Intelligence Agent、Detection Authoring Agent、Posture Prioritization Agent、Triage Agent、Attack Investigation Agent、Identity Risk Reduction Agent、MCP、集成场景，约二十页 | 读了 |
| Microsoft Tech Community 的一篇面向平台团队的介绍 | 读了 |
| 文章 A 公开的六张图（启动对话框、完成的会话、两次演示的一览图） | 看了 |
| Learn 上的入门、仪表盘、Web App Pen Test Agent、红队注意事项、MCP 工具参考、三篇 MCP 客户端教程 | 没读 |
| 那份中文解读所在的网页 | 自动抓取读不到正文（页面靠脚本渲染），用的是贴过来的文字 |

### 2.2 公开文档里的架构

- **产品**：文章 A 说它是「a multi-agent system that drives security outcomes」。它在 Defender 门户里，有新对话、会话、代理、剧本、洞察几个区。
- **代理（agent）**：「An autonomous or semi-autonomous software entity that can reason, use tools, and perform tasks」。每个代理有自己的 Microsoft Entra Agent ID 和角色分配，按最小权限，不借用使用者的权限。
- **剧本（playbook）**：「A reusable, agent-driven set of actions for a specific security objective」。由 Microsoft 预设，列表只读，这一版不能自建；有的要一个输入；要它用到的代理都启用了才能跑；都能手动启动，有的还能由自动化规则或日程启动。
- **会话（session）**：「the record of an agent interaction」，记下活动、决定、输入、输出、审批和人的介入。
- **交接**：「each agent's output can become a structured input for the next agent in sequence」。
- **模型**：Foundry Models 里的 Azure OpenAI 大模型。具体是哪些，文档没说。
- **分类**：红队（模拟攻击者以暴露弱点）有 Recon Agent 和 Web App Pen Test Agent；蓝队（检测、分诊、调查）有 Triage、Threat Intelligence、Attack Investigation、Detection Authoring；绿队（修复和加固）有 Posture Prioritization、Identity Risk Reduction。
- **四个入口**：对话（它替你挑剧本、填好输入、给一张剧本卡片）、直接跑剧本、单跑一个代理、自动化规则。
- **MCP**：预先授权的外部 MCP 客户端可以发现剧本、启动分析、查看会话、取摘要和 Markdown 报告。

### 2.3 十个预设剧本

| 剧本 | 用到的代理 | Athena 这次有没有对应 |
| --- | --- | --- |
| Protect against a threat | Threat Intelligence、Recon、Detection Authoring、Posture Prioritization | 有 |
| Extract threat intelligence | Threat Intelligence | 有 |
| Detect emerging threats | Threat Intelligence、Detection Authoring | 有 |
| Identify attack paths | Recon | 有 |
| Plan for posture remediation | Posture Prioritization | 有 |
| Triage alert | Triage | 部分：Athena 没有 Defender 那样的告警队列，但值守有自己的发现。「调查值守的发现」对它们做同一类事，只是不下真假的结论（见 5.2） |
| Investigate attack | Attack Investigation | 部分：同上。时间线、前后的发现、对应的技术、先核对什么，都只来自 Athena 自己的账本，不是一个租户里跨设备的事件数据 |
| Assess identity risks | Recon | 没有：它读的是 Entra 的身份和权限 |
| Reduce credential phishing risk | Identity Risk Reduction | 没有：同上，而且会建条件访问策略 |
| Close identity attack paths used in your environment | Identity Risk Reduction | 没有：同上 |

「Protect against a threat」里四个代理的顺序，公开材料有两种写法：文章 A 的演示是 Threat Intelligence、Recon、Detection Authoring、Posture Prioritization；剧本表和 Tech Community 的文章把后两个对调。Athena 用的是文章 A 的顺序，因为排序要用到「哪些技术没人看得见」，那是检测这一站的输出。文章 A 说这个剧本回答三个问题：「Am I exposed? Can I detect it? And what should I fix first?」

### 2.4 四个代理，文档各说了什么

| 代理 | 输入和输出 | 文档自己写明的边界 |
| --- | --- | --- |
| Threat Intelligence Agent | 输入是一篇威胁情报文章的网址（外部网址只收白名单域名）、一个行为人画像或一份报告。报告分七段：摘要、行为人画像、提取的指标（IP、域名、文件哈希、网址、邮箱）、ATT&CK 映射、和本环境的相关性、KQL 狩猎查询、按影响和可行性排序的防守建议 | 只有只读权限 |
| Recon Agent | 对 Azure 资源、Entra 身份和权限做只读的攻击路径推理，「a read-only, point-in-time assessment based on live data」。输出路径、证据、咽喉点和修复指引 | 不利用、不执行载荷、不改资源、不部署检测。「A run with no findings doesn't establish that the environment is secure.」「A potential attack path isn't proof that an attacker has used it.」 |
| Detection Authoring Agent | 报告分四段：摘要、覆盖矩阵、提议的检测、已有的相近检测。每条提议带查询、频率和回看窗口、严重程度、对应技术、告警量估计、已知的良性来源、调优建议、局限。在最多 14 天的数据上回放（数据量大时 7 天或 3 天，「Three days is the minimum」），标成「Ready to deploy」或「Requires tuning」 | 只建议：「never creates, enables, or modifies detection rules in your tenant」。「Ready to deploy」是「an estimate, not automatic deployment」。没有数据的表报成「a telemetry gap」 |
| Posture Prioritization Agent | 「an explainable, prioritized action plan based on risk, exploitability, exposure, asset criticality, and available signals」。每一行有风险和优先级、影响和可能性、涉及的资产、为什么排在这里、建议 | 只读。「If a value is unavailable, do not interpret it as low risk.」「Results may vary between runs.」 |

### 2.5 会话和监督

- 会话有五种状态：In progress、Waiting for input、Completed、Ended with Failures、Stopped。停掉的会话不能续，已经产出的东西留着。
- 代理停下来等人的时候，要的是审批（例子是停用账户、隔离设备）、补充信息或指引。人可以选 Approve、Reject（代理跳过那一步接着做）或 Suggest an alternative。
- 完成的会话页面分三栏：左边是活动和对话，中间是打开的报告（带着「AI-generated content may be incorrect. Check for accuracy.」的横幅），右边是目录：概览、任务、输入、输出。四个代理各出一份 Markdown 报告。

### 2.6 文章 A 的两次演示

两次都在 Microsoft 自己的模拟租户里做。文章说结果「reflect this tenant's configuration, not the source of the intel」。

| | 第一次：Defender 里的一篇活动画像 | 第二次：一家安全厂商的研究文章 |
| --- | --- | --- |
| 威胁情报 | 行为人 Storm-3358；11 项 ATT&CK 技术；8 个行动地址；2 条狩猎查询 | 13 项技术；5 个行动地址；20 个用户代理；因为用户代理太吵，狩猎指引转向行为 |
| 侦察 | 183 个面向互联网的候选资源；只凭配置确认不了上传或请求伪造的漏洞；候选是匿名可调的 Function App、不要订阅的上传接口、公开的存储容器 | 7 个带托管身份的公开工作负载，逐个假设被攻陷再顺着身份往下看：1 条高、2 条中、4 条低。只用了配置数据，「Nothing was exploited.」 |
| 检测 | 9 条检测覆盖全部 11 项技术；3 条评为可部署（网页服务器进程拉起命令行、可执行文件写进网站目录、密码喷洒之后登录成功），6 条要调 | 8 条检测覆盖 13 项里的 12 项；在 14 天的演示数据上回放零命中，文章说这「primarily shows that the queries run without generating obvious noise rather than proving they are ready to deploy」；一条什么都报的规则被否掉 |
| 排序 | 结论「exposed」；7 项风险 | 结论「significantly exposed」；19 项风险 |

### 2.7 从外面查不到的

- 产品的代码、提示词、用的是哪些模型、代理之间怎么编排，都没有公开。
- 提议的检测和狩猎查询的正文，文章没有贴，只说了每条是关于什么的。
- 排序用什么公式、凭什么说「exposed」或「significantly exposed」，只公开了考虑的因素（严重程度、可利用性、是否正被利用、能否从互联网到达、资产重要性、攻击路径上下文）。
- 会话保留多久、能不能改或删、哪些动作算高影响要审批，读过的页面上没有写。

## 3. 「逆向工程」做到了哪一步

这次的要求里有一句是对 Microsoft Perception 的架构、代码和功能做逆向工程并完整复刻。照实说：**代码这一层没有做，也做不了。**

- Microsoft Perception 是 Defender 门户里的一项托管服务，要客户登录才能用。它没有可以下载的安装包，代码跑在 Microsoft 的服务器上。所以没有可以合法拿到手的制品，也就没有可以反编译的东西。这次没有绕过任何登录，没有抓取登录后面的页面，没有反编译任何东西。
- 能做的是**净室式的功能对齐**：只看公开文档和公开文章，把「输入是什么、输出是什么、按什么顺序、有什么边界」记下来，再自己写一份做同样事情的代码。第 2 节的每一条都能在公开页面上找到。
- Athena 的实现和它在原理上就不一样：Perception 的代理是大模型；Athena 的四个站是确定性的代码，没有用模型（见第 8 节）。所以这是功能和流程的对齐，不是它的复制品。

两个工具各用在了哪里：

| 工具 | 做了什么 | 做不了什么 |
| --- | --- | --- |
| [REA](https://github.com/morluto/rea)（Reverse Engineer Anything，7.0.0） | 装了一份和原有的 6.8.0 并存的 7.0.0（它要 Node 22.23.4 以上，所以另装了一份 Node 24，没有动系统的 Node）。用在手边唯一有制品的地方：本仓库 `main` 分支上的 ARTEX 压缩包。静态清点了 894 个成员，并在源码里核对了文章 B 说的两个默认用户代理确实存在、行为和文章描述的一致（发一个短请求、不跟重定向、不保持连接、只读到够拿页面标题）。全程没有运行其中任何东西 | 对一项没有制品的云服务没有可分析的对象 |
| [craft-anything](https://github.com/storytold/craft-anything)（0.6.1，净室模式） | 用一个全新的、没有登录的浏览器打开公开页面，给每一条结论记下证据编号，产出一份调查报告：十条结论，每条都标着「亲眼看到」；五个没有答案的问题（就是 2.7 那几条，外加两种顺序的出入） | 没登录的浏览器只看得到公开页面；看不到服务内部 |

## 4. 对齐：Perception 的每一部分，在 Athena 里是什么

| Perception（公开文档） | Athena | 有意的不同 |
| --- | --- | --- |
| 预设剧本，列表只读 | `PLAYBOOKS` 里的六个剧本，写在代码里 | 只做了能落到一台个人电脑上的（见 2.3） |
| 代理：有自己的身份，最小权限 | 站（station）：一个只读的模块。以你的账户运行，从不提权，不调用远程服务，所以不需要另外的身份 | 没有用模型 |
| Threat Intelligence Agent | 第一站 `threat-intel.ts` | 只收文字，不收网址；不出 KQL，因为 Athena 没有 Defender 那样的数据表 |
| Recon Agent | 第二站 `recon.ts` | 读的是这一台电脑，不是云租户 |
| Detection Authoring Agent | 第三站 `detect.ts` | 草稿是 Sigma 格式；回放用的是这台电脑自己的日志；多一个评级「缺日志」和一个「没评」 |
| Posture Prioritization Agent | 第四站 `posture.ts` | 打分和下结论的规则写在代码和报告里，可以照着核对 |
| Triage Agent、Attack Investigation Agent | 另一站 `investigate.ts`，剧本「调查值守的发现」 | 对象是 Athena 值守自己的发现，不是 Defender 的告警；判断只有三种（单独一件、反复出现、几件事凑在一起），不说真阳性或假阳性 |
| 会话：五种状态 | `PlaybookSession` 和 `PlaybookStep` 两张表；三种状态：进行中、已完成、做完了但有一站失败 | 没有「等输入」和「已停止」：一次会话两三秒做完，中途没有需要人批准的动作 |
| 审批：Approve、Reject、Suggest an alternative | 起草的检测作为**一条待决提案**放进治理列表。批准只表示你看过了，什么都不会被启用 | 没有可批准的动作，所以没有「建议另一种做法」 |
| 代理之间交接结构化的输出 | 每一站的输出（JSON，存在 `PlaybookStep.output`）是下一站的输入 | — |
| 从对话进入 | 对话里叫得出剧本的名字：「防护剧本」「盘点攻击路径」「上次的剧本」 | 报告本身不从对话进（见 5.4） |
| MCP 服务器 | 没有做。有一个只听本机的接口 `GET/POST /api/playbook` | — |
| 自动化规则和日程 | 没有做，只能手动启动 | — |
| 红队的 Web App Pen Test Agent | 没有做，也不会做：Athena 不测试任何人 | — |
| 文章 B 建议的欺骗手段 | Athena 自己的门口：诱饵地址、慢回、假页面、假凭据（见 5.3） | 只放在 Athena 自己的端口上，不替你的别的服务布置 |
| 报告上的「AI 生成，可能有错」横幅 | 每份报告末尾写明：这是按词、句式和配置读出来的，可能漏，也可能读多 | — |

## 5. 新功能

### 5.1 六个剧本

| 剧本 | 终端里的名字 | 要不要报告 | 依次经过的站 |
| --- | --- | --- | --- |
| 针对一份威胁报告做防护 | `protect` | 要 | 威胁情报 → 侦察 → 检测 → 排序 |
| 只读威胁报告 | `extract` | 要 | 威胁情报 |
| 按一份威胁报告起草检测 | `detect` | 要 | 威胁情报 → 检测 |
| 盘点攻击路径 | `paths` | 不要 | 侦察 |
| 排修复顺序 | `posture` | 不要 | 侦察 → 排序 |
| 调查值守的发现 | `investigate` | 不要 | 调查 |

「盘点攻击路径」和「排修复顺序」没有报告可依，把技术表里每一类都当作「可能用到」，所以每一类东西都会看一遍。

### 5.2 每一站做什么

**第一站，威胁情报：对方做了什么。** 只读你给的那段文字，不读这台电脑，不联网，不问模型。

- 最多读 400,000 个字符，超过的部分不读并且会说。
- 读出**行为人**（按安全厂商起名的格式认，例如 `Storm-` 加四位数字、某某 Sleet、某某 Typhoon、APT 加数字）、**工具**的名字、**指标**和 **ATT&CK 技术**。只是样子像的不算：「Heavy Rain」不是行为人；sliver、nuclei 这类本身也是普通词的工具名，要写成名字、和别的工具排在一起、或者是一条释义的开头才算。
- 指标有十一种：IPv4、IPv6、域名、网址、MD5、SHA-1、SHA-256、邮箱、用户代理、漏洞编号、文件路径。内网地址不算，版本号（`kernel 5.15.0.91`）不当成地址。域名和网址只有在报告把它们写成点不开的样子（`hxxp`、`[.]`）时才算指标：没有处理过的链接是报告在引用来源。用户代理只在报告说了那是用户代理的地方取（提到用户代理的那一行，或者这样一个标题下面的格子），或者写成 `名字/*` 的时候取；`HTTP/1.1`、`tcp/22` 这类协议和端口不算。
- 技术有两种来历，报告里分开写：**报告写明了编号的**，和**从描述里读出来的**（附上原文里的那几个字）。Athena 的技术表有 66 项，编号、名称和战术取自 MITRE 公开的数据（Enterprise ATT&CK 20.1），不是手打的。报告里出现、表里没有的编号只列出来，不解读。报告里讲怎么防的那一段（建议、缓解措施）说的是防守，那里的描述不读成对方的技术；报告说「没有观察到」的编号也不算。
- 每项技术对应一类「防守方这边的东西」（对外的监听、口令登录、网站目录、放密钥的文件、备份、云租户等十九类）。后面三站靠它从「报告说了 T1110.003」走到「这台电脑上密码喷洒够得到什么」。
- 写进报告的每一个取自文章的值都先收拾过：网址和别的协议写成点不开的样子，图片和链接的写法拆开，终端会照着做的控制字符去掉。会话的名字也一样，因为它会出现在对话、终端和治理列表里。
- 一段文字里技术和指标都没读出来，这一站就算失败，后面的站不跑。只有一个像行为人的名字不够。

**第二站，侦察：我暴露吗。** 只读这一台电脑、此刻的配置。不连接任何端口，不发任何包，不尝试任何事。

- 读的东西：系统自己的监听端口列表（和体检用的是同一个读数）；五个常见网站目录里脚本文件的名字和修改时间（往下最多三层子目录，不跟链接）；进程表里有没有网页服务器进程拉起的命令行；系统口令文件的权限；`~/.ssh` 里私钥文件的名字和权限；用户目录里九种云和开发工具凭据文件在不在；以及体检里远程登录、凭据、补丁、备份、诱饵文件、值守这几项。文件的内容一律不读。体检是按「只看」的方式叫的：不布置诱饵文件，不给等着的更新开始计时，一个文件也不留。
- 输出三样。**第一，对照表**：报告里的技术要用到的每一类东西，这台电脑上是「这里有」「这里没有」「读不到」还是「不在这台电脑上」，附读到的依据。只读到一半的（进程表没读到，或者网站目录在、却列不出文件）算「读不到」，不算「没有」。**第二，先看的候选**：不限于本机的监听、网页服务器拉起的命令行、网站目录里名字递增的新脚本、别的账户也读得到的私钥、只凭口令的远程登录。**第三，假设被接管的路径**：对每个不限于本机的监听，假设它被接管，它够得到什么。它以你的账户运行、对所有网络接口开放、而且找得到密钥或凭据文件，是高；只对局域网开放，或者读不到是谁开的，是中；没找到这类文件，是低。凭据文件没读全的，不评成低。
- 「能不能真的被打进来」这一格永远不填确认：从配置里确认不了。每份报告末尾都写着这次读数的边界，其中一句是：这不能代替经过授权的渗透测试。

**第三站，检测：我看得见吗。** 把报告里的技术和 Athena 已经在看的东西对照，没覆盖的起草检测，并在这台电脑自己的日志上回放。

- **Athena 已经在看的**有九样：值守的四种读数（登录失败堆高、凭据或 SSH 公钥被改、新的计划任务、新的开机启动项）、诱饵文件，以及门口的四种迹象（见 5.3）。只有做这件事的那一部分真的在运行，才算「已经在看」：值守过去一天没有读数，或者门口还没有记录，覆盖表里写的是「会看，但现在没在看」。
- **会起草的检测**有九条，每条只在报告用到了它对应的技术时才出现：

| 草稿 | 要哪种日志 | Athena 能不能在本机回放 |
| --- | --- | --- |
| 网页服务器进程启动了命令行 | 进程启动日志 | 不能 |
| 脚本文件被写进网站目录 | 文件写入日志 | 不能 |
| 短时间里读了好几种放密钥的文件 | 进程启动日志 | 不能 |
| 对好几个账户试口令之后，同一来源登录成功 | 系统登录日志 | 能 |
| 一分钟里很多不同账户登录失败 | 系统登录日志 | 能 |
| 自己的网站日志里出现攻击框架默认的用户代理 | 网页服务器访问日志 | 能 |
| 一个来源一分钟里请求上百个不同路径，一半以上是错误 | 网页服务器访问日志 | 能 |
| 服务器类的程序向 webhook 或文件共享网站发请求 | 出站连接日志 | 不能 |
| 加了凭据之后一小时内又给了角色 | 云上的审计日志 | 不能：Athena 不读任何云租户，这条是给你带去云上用的草稿 |

- 每条草稿都写明：看什么、要哪种日志、多久看一次、对应哪些技术、正常情况下什么也会让它响、怎么调、它看不到什么，并附一份 Sigma 格式的规则。
- **评级有四种。**「缺日志」：这台电脑上没有它要的日志，或者 Athena 读不到。「没评，要你看」：日志在，但没有回放的办法，或者日志不够三天。「要先调」：按十四天折算的次数超过了这台电脑自己的参照线。「估计可以启用」：没有超过。参照线是过去十四天 Athena 的值守自己报了多少次，最少取 3。
- 回放了、一次没响的草稿，报告里会写明：这只说明它在这里不吵，不说明它抓得到。
- 只凭 curl、Wget 这类普通工具的默认用户代理就报的规则，**不起草**，并且写明理由。
- 草稿一条也不会被启用。它们作为一条待决提案放进治理列表，同一份报告再跑一次不会多出第二条。

**第四站，排序：先修什么。**

- 素材是体检的各项、侦察的候选，以及「报告里有、这里没人看得见的技术」（它单独算一项，叫盲区）。
- 分数 = 影响（1 到 3）× 可能（1 到 3）；报告里的技术用得到它，加 3；它在一条影响为高的路径上，加 1。
- 结论只数报告里的技术用得到的风险：有一项在 12 分以上、而且有三项在 9 分以上，是「显著暴露」；有一项在 9 分以上，是「暴露」；否则是「按读到的没有发现暴露」。没有报告的时候所有风险都数，线各低 3 分。端口或者体检没读到、又没有哪一项够得上线的时候，不下结论：没读过的机器，单子是空的也说明不了什么。
- 读不到的项目单独列一段，标题就叫「读不到的（不能当成低风险）」。
- 打分和结论的规则是 Athena 自己定的，不是 Microsoft 的。它们印在每份报告的末尾。

**另一站，调查：这件发现前后发生了什么。** 它不在上面那条线上，自成一个剧本。

- 只读 Athena 自己的审计账本。不读这台电脑，不读日志，不联网。
- 取值守最近报的一件事（一次读数里有好几件时，取分量最重的那一件；也可以指定账本里的一行），列出：前后一天之内值守还报了什么；过去十四天每一类各报了几次；哪些技术会留下这种迹象；先核对什么；Athena 当时是落了刀，还是只说了一次。
- 判断只有三种，规则是 Athena 自己定的：前后一天之内有两类以上不同的发现，是「几件事凑在一起」；否则同一类十四天里三次以上，是「反复出现」；否则是「单独一件」。
- 它不说「是入侵」或「是误报」。账本里只有时间、类别和数量，没有任务名、账户名或来源地址，凭这些下不了那样的结论。

### 5.3 门口：诱饵地址、慢回、假凭据

`scripts/serve.cjs` 是每个请求的必经之门。这次在跨站拒绝之后、次数限制之前加了一道（`scripts/door-watch.cjs`）：

| 看到什么 | 怎么回 | 记什么 |
| --- | --- | --- |
| 请求的是诱饵地址。一共 25 个，都是 Athena 的页面从来不用、自动探路的程序会先去试的地址：`/.env`、`/.git/config`、`/wp-login.php`、`/admin`、`/api/v1/users`、`/graphql`、`/server-status` 这几类 | 等 2 到 6 秒，回一张看着像回事、其实没用的假页面（假的设置文件、假的登录框、假的用户列表、假的服务器状态），答复里不带 Athena 的标头。同时最多拖着 8 个；再多的，或者一分钟超过 120 个的，直接回 404 | 迹象「诱饵」 |
| 假页面里的那串假凭据又出现在后来的请求里：在地址、`Authorization`（Bearer 或 Basic）、`Cookie`、`x-api-key` 里，或者在发给诱饵地址的表单里。假设置文件里当口令的那半串也认，大小写不论。这串字每次安装各不相同 | 照常处理这个请求 | 迹象「假凭据被用了」 |
| 用户代理以 `artex-enrich/` 开头 | 403。它请求的是诱饵地址时，照样用假页面拖着它 | 迹象「攻击框架的默认用户代理」 |
| 用户代理以 `norma/` 开头（一个代理 SDK 里取网页工具的默认值，不只这一个框架会带着它），或者是 curl、Wget 这类普通工具的默认值 | 照常处理 | 只计数，不算迹象 |
| 任意六十秒内 100 个以上不同的路径，其中 50 个以上得到客户端错误 | 照常处理（次数限制照常生效） | 迹象「成批试路径」，同一个六十秒只记一次 |

- **不留对方的一个字。** 记录在状态目录的 `door-watch.json` 里，只有每天的数量、四种迹象各自的次数和最后出现的时间，以及那串假凭据。对方发来的路径、地址、用户代理都不存，所以对方写的任何东西都到不了你面前。
- **不占你的名额。** 诱饵请求在次数限制之前就回掉了，所以对着诱饵地址猛敲，占不掉页面上按钮的名额。
- **写盘有上限。** 记录只有几百个字节，五秒内最多写一次。
- **读回来的记录要核对。** 记录放在别的程序也能写的文件夹里。读它之前先看它是不是一个大小正常的普通文件；未来的日子、离谱的数、还没到的时间，一概不收。
- **迹象怎么变成发现。** 每分钟的值守读这份记录，还没说过的迹象各算一件发现。同一种迹象一小时算一次；当时没人读到的（电脑睡着了，服务没在跑），下次读到时照样说，并说出是什么时候的事。它和别的发现走同一套步骤：先记后说、在演示账本上落刀、审计账本记一行。「假凭据被用了」落到已有的「隔离入站渠道」，并暂停对外模型调用 10 分钟。其余三种落到已有的「提高蜜标密度（只计数量）」，不暂停模型调用：它们是你浏览器里随便一个网页都能触发的，不该成为掐断托管模型的办法。没有新增动作，这台电脑上没有改动任何东西。杀开关按着的时候只说不落刀，松开以后再落。
- **可以关。** `.env` 里设 `ATHENA_DECOYS=0`（在命令行里设也行）：计数和发现照常，假页面和 403 都关掉。记录里写着每一次是回应了还是只记了数，说出来的话照着它来。

### 5.4 怎么用

控制台左栏多了「防护剧本」页（`/playbooks`）：选一个剧本，把报告的正文贴进去，点「开始」。页面上方是四栏一览，每一站一栏；下面可以展开四份完整的报告；最下面是做过的会话。

终端里：

```bash
npm run playbook -- protect 报告.txt          # 一份报告进，四个回答出
npm run playbook -- protect - < 报告.txt      # 从标准输入读
npm run playbook -- extract 报告.txt          # 只读报告，不读这台电脑
npm run playbook -- detect 报告.txt           # 读报告并起草检测
npm run playbook -- paths                     # 不用报告：盘点攻击路径
npm run playbook -- posture                   # 不用报告：排修复顺序
npm run playbook -- investigate [账本编号]     # 不用报告：调查值守最近的一件发现
npm run playbook -- sessions                  # 做过的会话
npm run playbook -- show <会话编号> [站名]     # 看一次会话的报告
```

可以加 `--title "名字"` 给报告起名，`--out 文件夹` 把四份报告另存成 Markdown 文件，`--dry` 不写账本。要读本机的剧本，在终端里跑的时候会向 Athena 自己的端口问一句前置守卫在不在（和 `npm run basics` 一样）；除此之外不发任何请求。

对话里：

| 你说 | Athena 做什么 |
| --- | --- |
| 「防护剧本」「威胁防护」 | 说明怎么用，并给出最近一次会话的一览 |
| 「盘点攻击路径」「看看攻击路径」 | 跑「盘点攻击路径」这个不用报告的剧本，回答一览 |
| 「上次的剧本」「最近的防护剧本的结果」 | 给出最近一次会话的一览 |
| 「调查发现」「调查一下刚才的那件发现」 | 跑「调查值守的发现」，回答一览。它只读 Athena 自己的账本 |
| 一整句别的话里带着这些词 | 不是命令，交给原有的规则 |

**报告不从对话进。** 威胁报告里会点名攻击工具，对话的拒绝闸看到这些名字会整句拒绝。这道闸没有为剧本放宽，所以报告走页面、终端或接口。

**Athena 不去取网址。** 给它网址，它会请你把文章的文字贴进来。报告里的地址是要防的东西，不是要访问的东西。

本机接口（只接受这台电脑、Athena 自己的页面或本机工具）：`GET /api/playbook` 列出剧本和会话，`GET /api/playbook?id=…` 取一次会话和它的报告，`POST /api/playbook` 以 `{ playbook, text, title }` 启动一次。

## 6. 原理

1. **每一站都只读。** 读你贴的文字，读这台电脑自己的配置和日志。不连接别的机器，不改任何设置。除了账本里这次会话的记录和那一条待决提案，不写任何东西。
2. **文字进，不取网址。** 报告是你贴的文字或你指的文件。里面的东西不会被跟随、下载或执行。
3. **不用模型。** 四个站是确定性的代码。同一份报告、同一台机器、同一时刻，结果相同，每一行都能对着原文和代码核对。
4. **读不到就说读不到。** 读不到的读数不会被当成「没有」，更不会被当成「低风险」。
5. **只起草，不启用。** 检测是草稿，等你看。
6. **只留数量。** 门口的记录里没有对方发来的任何文字。
7. **动作清单不变。** 门口的发现落到已有的模块和已有的动作上。十五个已签名动作没有变成十六个。
8. **规则写在明处。** 评级的参照线、打分、下结论的规则都写在代码开头和报告末尾。
9. **照实说边界。** 每份侦察报告都写着：没有连接任何端口，确认不了能不能被打进来，没有发现不等于安全。

## 7. 架构

```mermaid
flowchart TB
  subgraph entry["报告怎么进来"]
    page["控制台「防护剧本」页：贴正文"]
    cli["终端：npm run playbook"]
    api["本机接口：POST /api/playbook"]
  end
  chat["对话：只认剧本的名字，不收报告"]
  entry --> run["runPlaybook：按剧本的顺序一站一站跑"]
  chat -- "盘点攻击路径、调查发现（不用报告）" --> run
  run --> s5["另一站 调查 investigate.ts：只读 Athena 自己的审计账本"]
  run --> s1["① 威胁情报 threat-intel.ts：只读这段文字"]
  s1 -- "技术、指标、行为人" --> s2["② 侦察 recon.ts：只读这台电脑的配置"]
  s2 -- "有没有、候选、路径" --> s3["③ 检测 detect.ts：对照、起草、在本机日志上回放"]
  s3 -- "覆盖表、草稿、评级" --> s4["④ 排序 posture.ts：影响 × 可能，报告用得到的加分"]
  s2 -. 读 .-> host["系统自己的端口列表、网站目录的文件名、进程表、文件权限、体检的各项"]
  s3 -. 读 .-> logs["系统登录日志、网页访问日志、审计账本里值守的发现"]
  run --> ledger[("账本：PlaybookSession、PlaybookStep、AuditEvent 一行、GovernanceProposal 一条待决提案")]
  subgraph door["scripts/serve.cjs：每个请求的必经之门"]
    guard["回环 Host 守卫 → 跨站拒绝"] --> count["门口记数 door-watch.cjs"]
    count -- "诱饵地址" --> slow["慢慢回一张没用的假页面"]
    count -- "攻击框架默认的用户代理" --> deny["403"]
    count -- "其余" --> limit["次数限制 → Next.js 应用"]
  end
  count --> record["状态目录 door-watch.json：每天的数量、四种迹象的时间"]
  record --> beat["每分钟的值守：还没说过的迹象算作发现，同一种一小时一次"]
  beat --> cut["已有的动作（演示账本）：提高蜜标密度 / 隔离入站渠道；审计账本记一行；假凭据被用了才暂停对外模型调用"]
  record -. "过去十四天的合计" .-> s3
```

两条路互不依赖：剧本是你叫的，门口是服务自己一直在做的。它们共用的只有账本和状态目录。

## 8. 模型

这次新增的功能**不使用任何大模型**。这一点和 Microsoft Perception 相反，是有意的：

- 威胁报告是别人写的文字，里面可以藏着写给模型看的话。把它交给一个能调工具的模型，就多了一条注入的路。确定性的代码只认它认得的格式，别的一概当普通文字。
- Athena 的规矩是模型只能决定说什么，不能决定做什么。读一台电脑的配置、给风险排序，要的是每次都一样、每一行都查得到出处。
- 代价是明摆着的：按词和句式读报告，不如大模型读得活。漏读和多读都会有，报告末尾每次都说。

| 用途 | 用哪个模型 | 模型能决定什么 |
| --- | --- | --- |
| 闲聊回答 | 五席模型栈：本机 Ollama 上的 Qwen3，或你配了密钥的托管席位 | 只决定说什么；回答要过两道校验 |
| 给规则没认出的陈述提一个读法 | 只用本机 Ollama 席位 | 只能从固定类别里选，还要你回「确认」 |
| 安全审计的搜寻和验证 | 只用本机 Ollama 席位 | 只能给出「待验证」或「驳回」 |
| 注入判定 | 本机文本分类器 | 只输出「正常」或「注入」 |
| **防护剧本的各站、门口** | **不用模型** | — |

报告的文字不会进入任何模型的提示：它不经过对话，各站也不调用模型。

## 9. 代码

| 文件 | 行数 | 做什么 |
| --- | --- | --- |
| `src/lib/os/playbook/index.ts` | 283 | 六个剧本的定义；`runPlaybook` 按顺序跑各站、写会话、写待决提案；一览的文字 |
| `src/lib/os/playbook/attack.ts` | 158 | 66 项 ATT&CK 技术：编号、名称、战术（取自 MITRE 的数据），以及每项对应的「防守方这边的东西」和在描述里认出它的线索 |
| `src/lib/os/playbook/threat-intel.ts` | 419 | 第一站：读报告，取行为人、工具、指标、技术、行为特征，排防守建议；报告里的值写成不会被点开的样子 |
| `src/lib/os/playbook/recon.ts` | 352 | 第二站：读本机的几样事实（文件名、权限、进程表），对照、候选、假设被接管的路径、读数的边界 |
| `src/lib/os/playbook/detect.ts` | 818 | 第三站：已有的九样检测、九条草稿和它们的 Sigma 规则、登录日志和访问日志的解析、回放、评级 |
| `src/lib/os/playbook/posture.ts` | 179 | 第四站：打分、排序、结论、读不到的清单 |
| `src/lib/os/playbook/investigate.ts` | 174 | 另一站：把值守的一件发现放回前后文里；账本的行怎么读、三种判断、每一类先核对什么 |
| `src/lib/os/playbook/door.ts` | 125 | 把门口的记录读成值守的发现；每种迹象落到哪个已有的模块 |
| `scripts/door-watch.cjs` | 426 | 门口：诱饵地址表、假页面、用户代理分类、突发的判定、按天的记录、限频写盘。纯函数，时钟从外面传入 |
| `scripts/serve.cjs` | 改动 | 把门口放在跨站拒绝之后、次数限制之前；`ATHENA_DECOYS`；退出时把记录写下来 |
| `scripts/playbook.ts` | 185 | `npm run playbook` |
| `scripts/self-check-playbook.ts` | 664 | 这些功能的自检，176 处断言（有的在循环里，逐条各算一次） |
| `scripts/self-check.ts` | 改动 | 调用上面这个 |
| `src/app/api/playbook/route.ts` | 70 | 本机接口：列出、取一次会话、启动一次；请求体边读边数，超过上限就停 |
| `src/app/(console)/playbooks/page.tsx` | 136 | 控制台页面：启动表单、四栏一览、四份报告、做过的会话 |
| `src/app/(console)/layout.tsx` | 改动 | 左栏加「防护剧本」 |
| `src/app/api/bot/route.ts` | 改动 | 值守分支读门口的迹象；对话里的 `playbook` 意图 |
| `src/lib/os/dot-mind.ts` | 改动 | `playbook` 意图：整句话只是剧本的名字才算 |
| `src/lib/os/basics/notices.ts` | 改动 | 「门口」这一类待说的事：主体只能是四个固定的词 |
| `src/lib/os/local-breaker.ts` | 改动 | 发现的种类多了「门口」 |
| `src/lib/os/memory-note.ts` | 24 | 内存用到上限的六成时给主人的一句话：开发模式下说明原因和怎么办 |
| `package.json` | 改动 | 新增 `npm run playbook` 和平时使用的 `npm run serve` |
| `prisma/schema.prisma` | 改动 | 两张新表和一份迁移 |

## 10. 数据库和 ER 图

SQLite，一个文件。这次从十张表变成十二张。新增的两张：

- **PlaybookSession**：每次会话一行。不存报告的全文，只存它的 sha256、字符数和开头 300 个字符（处理成点不开的样子）。
- **PlaybookStep**：会话里的每一站一行。`output` 是这一站的结构化输出（JSON），`report` 是给人看的 Markdown。

```mermaid
erDiagram
  PlaybookSession ||--o{ PlaybookStep : "sessionId，删会话时一起删"
  PlaybookSession }o..|| AuditEvent : "每次会话记一行 playbook_run，没有外键"
  PlaybookSession }o..o| GovernanceProposal : "起草了检测时一条 detection-drafts，没有外键"

  PlaybookSession {
    string id PK
    datetime startedAt
    datetime finishedAt "可空"
    string playbook "五个剧本名之一"
    string title "报告的名字"
    string inputSha "报告全文的 sha256"
    int inputChars
    string excerpt "开头 300 个字符，处理过"
    string status "in_progress、completed、ended_with_failures"
    string verdict "可空：显著暴露、暴露、没有发现、读不到"
    string glance "JSON：每一站的几行一览"
  }
  PlaybookStep {
    string id PK
    string sessionId FK
    int ordinal "第几站"
    string station "四个站名之一"
    string status "in_progress、completed、failed"
    datetime startedAt "可空"
    datetime finishedAt "可空"
    string output "JSON：这一站的结构化输出"
    string report "Markdown"
  }
  AuditEvent {
    string id PK
    datetime at
    string actor
    string moduleSlug
    string action "新增 playbook_run"
    string detail
  }
  GovernanceProposal {
    string id PK
    string kind "新增 detection-drafts"
    string title
    string status
    boolean merged
  }
```

其余十张表的完整字段见 [CODE-AND-DATA.zh.md](CODE-AND-DATA.zh.md)。

账本之外，状态目录（Linux 是 `~/.local/state/athena/`，Windows 是 `%LOCALAPPDATA%\athena\`）里多了一个文件：

| 文件 | 内容 |
| --- | --- |
| `door-watch.json` | 这次安装专属的那串假凭据；最近十四天每天的合计（有请求的分钟数、请求数、诱饵请求数、三类用户代理的次数、突发的次数）；四种迹象各自的次数、最后出现的时间，以及当时是回应了还是只记了数。只有本账户能读写 |

## 11. 目录树

只列和这次有关的部分，带 `+` 的是新增的，带 `~` 的是改过的。

```text
Athena/
├── .env.example                      ~ 新增 ATHENA_DECOYS
├── package.json                      ~ 新增 npm run playbook、npm run serve
├── docs/
│   └── THREAT-PLAYBOOKS.{zh,en,ja}.md   + 这一页
├── prisma/
│   ├── schema.prisma                 ~ PlaybookSession、PlaybookStep
│   └── migrations/20261201100000_playbooks/migration.sql   +
├── scripts/
│   ├── serve.cjs                     ~ 门口放在跨站拒绝和次数限制之间
│   ├── door-watch.cjs                + 诱饵、慢回、假凭据、按天的记录
│   ├── playbook.ts                   + npm run playbook
│   ├── self-check.ts                 ~ 调用下面这个
│   └── self-check-playbook.ts        + 176 处断言
└── src/
    ├── app/
    │   ├── (console)/
    │   │   ├── layout.tsx            ~ 左栏加「防护剧本」
    │   │   └── playbooks/page.tsx    + 启动、一览、报告、会话
    │   └── api/
    │       ├── bot/route.ts          ~ 值守读门口的迹象；playbook 意图
    │       └── playbook/route.ts     + 本机接口
    └── lib/os/
        ├── playbook/                 + 八个文件，见第 9 节
        ├── basics/notices.ts         ~ 「门口」这一类待说的事
        ├── dot-mind.ts               ~ playbook 意图
        ├── memory-note.ts            + 内存快用完时给主人的一句话
        └── local-breaker.ts          ~ 发现的种类多了「门口」
```

## 12. 测试

**自检**（`npm run check`）新增 176 处断言（有的在循环里，逐条各算一次），不联网、不用模型，也不依赖跑它的机器：报告是为自检写的两段短文，主机读数从外面传入，账本用真账本的临时副本。它分十段：技术表、读报告、侦察、检测、排序、剧本和会话、门口、对话里只认剧本的名字、调查值守的发现、内存快用完时要说。

**实机测试**在隔离的临时副本里做：生产构建，只听 127.0.0.1，有自己的账本、状态目录和端口，不碰真账本，也没有向 Athena 之外的任何地址发过请求。下表是 2026-12-02 在最终代码上用命令行做的。和开发机自己有关的读数（它开着哪些端口、补丁打到哪里）不写在这里。

| 测什么 | 结果 |
| --- | --- |
| 把文章 B 的全文（58,483 个字符）经接口交给「针对一份威胁报告做防护」 | 200，2.6 秒，四站都做完。第一站读出 42 项技术：Microsoft 自己列的 30 个编号全部在内，另外 12 项是从描述里读出来的；6 个行为人，22 个工具，2 个用户代理，5 条行为特征。起草 9 条检测，留下一条待决提案 |
| 同一篇文章再跑一次 | 多一次会话，没有多出第二条提案 |
| 接口的拒绝 | 给网址不给正文 400；不存在的剧本 400；两百万个字符 413；不是 JSON 400；别的站点发来的 403；不存在的会话编号 404 |
| 页面 `/playbooks`，以及不带脚本提交「开始」的表单 | 页面 200，四站的标题都在；表单提交得到 303，转到这次会话的页面；正文太短时转回提示页 |
| 对话：「防护剧本」「盘点攻击路径」「攻击路径」「调查发现」「攻击路径是什么」 | 依次是：说明加最近一次会话；跑「盘点攻击路径」；只给说明（没带动词，不读本机）；跑调查（这时还没有发现，照实说没有）；交给普通对话 |
| 六个诱饵地址：`/.env`、`/.git/config`、`/wp-login.php`、`/admin`、`/api/v1/users`、`/server-status` | 都是 200，2.3 到 5.7 秒；答复的标头和正文里没有 Athena 的名字，没有前置守卫的标头 |
| 四个真的地址：`/`、`/api/status`、`/playbooks`、`/basics` | 都是 200，0.03 秒以内 |
| 用户代理 `artex-enrich/1.0`、`norma/0.4`、`curl/8.5.0` | 403、200、200 |
| 同时发 12 个诱饵请求 | 8 个慢慢回（2.6 到 5.3 秒），4 个立刻 404 |
| 120 个不同的、不存在的地址 | 120 个 404，记下一次「成批试路径」 |
| 把假凭据放在地址里带回来 | 请求照常 200，记下「假凭据被用了」 |
| 这之后的门口记录 | 354 个字节，权限 600，里面没有任何请求过的路径或用户代理 |
| 没有页面，等值守 | 50 秒内账本里多出四行 `local_breaker`，各带迹象名：三种落在「提高蜜标密度」，假凭据那一种落在「隔离入站渠道」。页面轮询拿到四句话，只有假凭据那一句带着「对外模型调用先停」。一分钟后还是四行 |
| 向诱饵地址连发 70 次写入，再向一个页面路径连发 61 次写入 | 前者 8 个 200、62 个 404；后者前 60 次放行，第 61 次 429：诱饵请求没有占控制名额。这时按下杀开关仍是 200 |
| 有了发现之后说「调查发现」 | 取的是分量最重的那一件（假凭据被用了）；前后一天之内 4 件、4 类；判断是「几件不同的事凑在一起」，并说明是不是入侵账本判断不了 |
| 设 `ATHENA_DECOYS=0` 重启，命令行里设一次，写在 `.env` 里一次 | 两次一样：`/.env` 立刻 404，带前置守卫的标头；那个用户代理得到 200；记录照常计数，并记下「没有回应」。值守说出来的两句话都是「只记了数」 |
| 不写账本地跑一次剧本，前后各列一遍状态目录和列出的文件夹 | 一个文件也没有多 |

**评审**做了两轮。第一轮是写的人自己重读；第二轮请了两位看不到作者结论的评审，一位看门口，一位看各站。看各站的那一位因为登录会话过期，没有交回报告；它留下的实验脚本和输出由作者逐条重跑、核对后采用。两轮加上实测，改掉了下面这些，列出来免得以后重犯：

- 登录日志的回放，在一个来源有上万条失败记录时会算得极慢，而真的密码喷洒正是这种日志。改成只走一遍。
- 读报告和读日志的几条匹配规则，遇到专门写来拖慢它的文字（一长串数字，一行里重复几十次的关键字，没有结尾引号的请求）要算二十秒以上。都改成不在同一段文字上来回走，并加了计时的断言。
- 门口每来一个诱饵请求就同步写一次盘，记录还会长到一兆以上。改成按天汇总，五秒最多写一次。
- 同一种迹象原来十二小时只说一次，而且过了十分钟没人读就再也不说。改成按小时算，过多久都要说一次。
- `ATHENA_DECOYS=0` 写在 `.env` 里不起作用（开关读得太早），说出来的话却是「关着」。
- 假凭据被带回来时落到了不对的动作上；放在 Basic 里、写成大写或者经表单带回来时认不出。
- 被人改过的门口记录能把真的日子挤掉，能约好时间编出一件发现；记录的位置上放一根管道能让服务卡住。
- 读不到的读数有几处被说成了「没有」：进程表没读到，网站目录列不出，体检没读到。
- 不用报告的剧本在排出五项风险的同时，下了「没有发现暴露」的结论。
- 剧本叫体检的时候顺带布置了诱饵文件，和「每一站都只读」这句话不符。
- 报告里的控制字符、大写的 `HTTP://`、图片和链接的写法，能原样进到报告和会话的名字里。
- 读报告的误读：`enrollment` 读成了大模型，`corridor` 读成了越权访问，「Heavy Rain」读成了行为人；句子末尾的地址和缩写的 IPv6 读不出。
- 实测还撞见普通对话的一个旧问题：模型席位 40 秒没有答复时，请求以空的 500 结束。现在照实说没有席位。
- 最后一条是交付之后才发现的。按开发模式（`npm run dev`）一直开着的服务，五天半之后因为内存用完自己停了，值守也跟着停了。量下来，开发模式下每一次值守留下约 0.4 MB，每打开一次页面约 1 MB，都不再释放；同样的请求在正式模式下，600 次值守前后内存是 69 MB 和 70 MB。这不是剧本或门口的代码造成的，开发模式下任何请求都一样。现在平时使用的命令是 `npm run serve`（先构建，再以正式模式启动）；开发模式启动时终端里会提醒；内存用到上限的六成时，对话里会说。

没有做的测试：没有在浏览器里点过这一页（页面和表单是用命令行取回、提交核对的）；Windows 上没有跑过；没有用真实的入侵流量测过，门口的测试用的都是自己发的请求。

## 13. 部署

和原来一样，见 [GETTING-STARTED.zh.md](GETTING-STARTED.zh.md)。已经装过的，拉取新代码之后再运行一次 `npm run setup`：它会把新的迁移（两张表）应用到账本上，原有的数据不动。然后用 `npm run serve` 启动（要一直开着的话不要用 `npm run dev`，见第 14 节）。动手之前先备份账本：`npm run basics -- backup`。

没有新的依赖，没有新的必填设置。`ATHENA_DECOYS` 不设就是开着。

## 14. 已知的限制

- **这不是 Microsoft Perception，也不是它的复制品。** 对齐的是公开文档里的流程和边界。它的代码、提示词、模型和编排从外面看不到（见第 3 节）。
- **读报告靠的是词和句式。** 没写编号、说法又不在线索里的技术会漏；一句泛泛的话也可能被读成一项技术。所以「从描述里读出来的」每一项都附着原文。日文和别的语言的报告，只有写明的编号、指标和少数说法认得出。
- **技术表只有 66 项。** 是关于自动化入侵的报告常点到的，加上一台电脑说得上话的那些。表外的编号只列出，不解读。
- **侦察只看得到这一台电脑。** 云租户、Windows 域、路由器和防火墙，Athena 都不读；报告里落在这些地方的技术会标成「不在这台电脑上」。在 WSL 里读的是 Linux 这一侧。
- **「不限于本机」说的是监听范围。** 防火墙或路由器有没有挡住它，Athena 不读。
- **Windows 上读不出一个监听是哪个账户开的。** 那里的路径按最坏的情况算，报告里会写明。
- **回放只读得懂几种日志。** Linux 上 sshd 写进系统登录日志的行，以及常见格式的网页访问日志。进程启动、文件写入、出站连接这三类日志 Athena 不读，对应的草稿标成「缺日志」或「没评」。Windows 上目前没有回放。
- **「估计可以启用」只是估计。** 参照线是这台电脑自己过去十四天的值守次数，日志少、机器闲的时候很容易「一次没响」。
- **Sigma 规则是草稿。** 字段名取的是 Sigma 的通用写法，拿到你自己的日志系统里要对一遍字段，再调。
- **打分和结论的规则是 Athena 自己定的。** 它们可以核对，但没有经过大量环境的校准。
- **门口只守 Athena 自己的端口。** 它不是你别的服务的蜜罐。Athena 只听本机，所以敲门的只能是这台电脑上的程序，或者你浏览器里打开的网页。
- **假凭据只在标头、地址和诱饵表单里找。** 发给真接口的请求体不看：那是应用自己要读的，门口不碰。
- **只认一个框架的默认用户代理。** 对方改掉默认值就认不出，文章 B 自己也这么说。这一条是旁证，不是防线。
- **同一种迹象一小时内只说一次。** 这期间的次数在记录里，不在对话里。
- **你浏览器里的网页也敲得到这扇门。** 一个网页可以让你的浏览器去请求诱饵地址或成批试路径，Athena 会说一次、在账本上记一行。网页读不到假页面的内容，所以拿不到假凭据，也就触发不了会暂停模型调用的那一种迹象。
- **调查只看得到 Athena 自己的账本。** 里面只有时间、类别和数量。任务叫什么、账户是哪个、来源是哪里，要你自己到系统里去看；值守没在运行的时间里发生的事不在里面。
- **开发模式不能一直开着。** `npm run dev` 是改代码时用的：它给每个请求留着调试记录，内存只涨不落，连续跑几天会自己停掉，值守也跟着停。平时使用 `npm run serve`。
- **没有做的部分。** 身份风险的三个剧本、MCP、自动化规则和日程、会话里的追问。告警分诊和攻击调查只做到 Athena 自己的发现这一层。

## 15. 来源

Microsoft 的两篇文章：
[文章 A：Defending against ARTEX with Microsoft Perception（2026-11-29）](https://www.microsoft.com/en-us/security/blog/2026/11/29/defending-against-artex-with-microsoft-perception/) ·
[文章 B：What defenders need to know about ARTEX（2026-11-25）](https://www.microsoft.com/en-us/security/blog/2026/11/25/what-defenders-need-to-know-artex-agentic-ai-framework-threat-actors-abuse/)

Microsoft Perception 的公开文档：
[Microsoft Learn：agentic-security 一节](https://learn.microsoft.com/en-us/security/agentic-security/) ·
[概览](https://learn.microsoft.com/en-us/security/agentic-security/agentic-security-overview) ·
[剧本](https://learn.microsoft.com/en-us/security/agentic-security/agentic-security-playbooks) ·
[会话](https://learn.microsoft.com/en-us/security/agentic-security/agentic-security-sessions) ·
[Threat Intelligence Agent](https://learn.microsoft.com/en-us/security/agentic-security/threat-intelligence-agent) ·
[Recon Agent](https://learn.microsoft.com/en-us/security/agentic-security/recon-agent) ·
[Detection Authoring Agent](https://learn.microsoft.com/en-us/security/agentic-security/detection-authoring-agent) ·
[Posture Prioritization Agent](https://learn.microsoft.com/en-us/security/agentic-security/posture-prioritization-agent) ·
[Tech Community 的介绍](https://techcommunity.microsoft.com/blog/azureinfrastructureblog/microsoft-perception-for-azure-platform-teams-how-multi-agent-security-works/4574740)

技术表和规则格式：
[MITRE ATT&CK](https://attack.mitre.org/)（Enterprise 20.1；编号、名称和战术按其使用条款转载：© 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.） ·
[Sigma 规则格式](https://github.com/SigmaHQ/sigma-specification)

调研用的工具：
[REA](https://github.com/morluto/rea)（[官网](https://rea.tools/)） ·
[craft-anything](https://github.com/storytold/craft-anything)

Microsoft、Microsoft Defender、Microsoft Entra、Azure 和 Microsoft Perception 是 Microsoft 的商标，这里只用来指称它们本身。Athena 用到的全部资料和开源资源见 [SOURCES.zh.md](SOURCES.zh.md)。
