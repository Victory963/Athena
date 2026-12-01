# AI 攻击时代的基本功：调研，以及 Athena 的对应功能（2026-11-16）

中文 · [English](AI-ERA-BASICS.en.md) · [日本語](AI-ERA-BASICS.ja.md)

这一页做两件事。第一，把东洋经济在线 2026 年 11 月 16 日那篇报道里的每个课题逐一查证：〈AIは「システムの裏口」を狙う…日銀とOpenAIが語る《サイバー攻撃対策基本編》攻撃検証用のAIは"課題の95%"を完遂〉（石井徹，[MSN 转载](https://www.msn.com/ja-jp/technology/artificial-intelligence/ai%E3%81%AF-%E3%82%B7%E3%82%B9%E3%83%86%E3%83%A0%E3%81%AE%E8%A3%8F%E5%8F%A3-%E3%82%92%E7%8B%99%E3%81%86-%E6%97%A5%E9%8A%80%E3%81%A8openai%E3%81%8C%E8%AA%9E%E3%82%8B-%E3%82%B5%E3%82%A4%E3%83%90%E3%83%BC%E6%94%BB%E6%92%83%E5%AF%BE%E7%AD%96%E5%9F%BA%E6%9C%AC%E7%B7%A8-%E6%94%BB%E6%92%83%E6%A4%9C%E8%A8%BC%E7%94%A8%E3%81%AEai%E3%81%AF-%E8%AA%B2%E9%A1%8C%E3%81%AE95-%E3%82%92%E5%AE%8C%E9%81%82/ar-AA2huQ6A)）。第二，说明 Athena 为这些课题新增了什么、怎么做的、怎么测的。

文章的结论只有一句：攻击方已经用上 AI，守的一方要先把基本功做扎实，再谈用 AI 找漏洞。Athena 这次加的就是基本功。它没有新增任何动作，十五个已签名动作不变；没有引入任何进攻工具；不探测别的机器。

如果你只想用，直接看第 4 节的「怎么用」和第 12 节的部署指南。

## 1. 文章讲了什么

- 9 月底到 10 月初，韩国多家银行被攻击，新韩银行约 2.5 万名客户的信息被盗。CrowdStrike 认为攻击者很可能只有一个人，用的是网上能拿到的 AI 渗透测试工具加对话式 AI。
- 10 月 23 日，日本银行的盐谷匡介在 Security Days Fall 2026 上说：AI 找的是「负责人盯不到的后门和窗户」。一个人借助 AI 代理可以同时攻击几十家公司，而且每家用的手法都不一样。
- 被盯上的是容易被推迟打补丁的地方：和代理店对接的软件、VPN 设备、贷款和开户的申请网站、开发环境。手机 App 也是入口。勒索软件案例里，连放在线上的备份也被加密了。
- OpenAI 的回答是「用 AI 对付 AI」：为攻击验证调校过的 GPT-5.6-Cyber 只给通过审核的防守方用。
- 两位讲者的共识：先做基本对策。差别只在顺序：没有基本功就用 AI 点检，会被一次冒出来的大量弱点压垮。

## 2. 调研：逐个课题核实

每一条都注明了来源的类型。「一手，已读」指我们打开并读了发布者自己的原文；「二手」指正规媒体或厂商的转述；「没能核实」会直接写出来。调研日期是 2026-11-16。

### 2.1 韩国银行事件

| 事实 | 来源 |
| --- | --- |
| 新韩银行 9 月 30 日确认、10 月 1 日公开，约 2.5 万名客户。泄露的是姓名、电话、年收入、可贷额度等。出事的不是网银，而是**外部贷款中介用来查询贷款进度的移动查询服务** | 二手：Korea Herald、Korea Times（10 月 2 日） |
| KB 国民银行 119 人，出事的是**员工用的移动支持系统**；韩亚银行 89 人，出事的是**销售支持系统**，「和网银、手机银行的交易系统是分开的」；BNK 釜山银行 11 名外包人员 | 同上 |
| 路透社 10 月 8 日：9 月底以来至少九家韩国银行公开或被报道成为目标 | 二手：路透社稿件的转载 |
| CrowdStrike 10 月 7 日的报告标题是〈Unknown Threat Actor Uses AI-Driven ARTEX to Target South Korean Finance〉。工具是 **ARTEX**，「一个近期发布的开源代理式渗透测试工具」。报告以中等把握认为行为人可能说中文、以牟利为目的 | 一手，已读（上一轮抓取的正文） |
| 韩国金融委员会 10 月 4 日召集全金融业紧急会议，要求：找出**每一个对外暴露的 IT 资产和服务**并重新检查；对外访问**原则上全部阻断**，确有必要的只给最小权限；快速共享攻击来源和手法 | 一手文本经小媒体全文转载，已读；官方页面超时没能打开 |
| FBI 11 月 13 日就 ARTEX 发出通告：它让「技术能力很低的行为人也能同时对多个目标发动复杂行动」，有的入侵从选定目标到拿到高权限不到三小时。最容易中招的是**被忽视的系统**：合作方门户、员工应用、遗留服务、第三方集成。建议包括盘点对外应用、给敏感接口限速 | 二手：BleepingComputer（11 月 15 日）；FBI 原文没能打开 |

和文章不一致的地方：

- 文章说 CrowdStrike 认为「很可能只有一个人」。这是路透社的表述（并引用了 CrowdStrike 高管「一个人就能在很短时间里瞄准很多客户」的话）。CrowdStrike 自己的报告没有写操作者人数。
- 文章说「对话式 AI」。报道里点名的不止聊天机器人，还有编程代理和多个大模型。

对 Athena 的意义：ARTEX 正是 Athena 已经做了对手画像的那个框架（见 [ADVERSARY-ARTEX.zh.md](ADVERSARY-ARTEX.zh.md)）。画像负责「认出它」；这一页的基本功负责「它来之前把门窗关好」。

### 2.2 日本银行的讲演

- 场次：Security Days Fall 2026 东京会场，10 月 23 日 12:45–13:15，题目〈AI悪用リスクに備える：進化するサイバー脅威と金融機関に求められるサイバーセキュリティ〉，讲者是日本银行金融机构局参事役兼上席考查役（系统·业务连续性担当）。来源：主办方的场次表（搜索结果确认）。讲演的幻灯片没有找到公开版本，下面的内容来自报道里的照片和正文。
- 「优先系统」的确定：短期应对里，用**影响度 × 被攻击的可能性**两条轴，确定要优先处理的系统；面向员工等、不对公众开放的系统也是目标。
- 手机 App：攻击者用 AI 分析 App，取出 App 和服务器通信用的凭据，绕过 App 直接向服务器发指令。对策是**限制通信次数**，并严格管理凭据的**权限和有效期**。日本内阁官房 11 月 5 日的通知里把这类手法叫作 A2B（App-to-Backend），对策写得更细（见 2.4）。
- 勒索软件案例：委托方的管理员账号泄露，没有用多因素认证，部分系统没有 EDR 和 24 小时监控，放在线上的部分备份也被加密。对策是**和网络隔离的备份**、**删除过了保存期限的客户信息**、**多因素认证**。这家物流公司是谁，报道没有写，我们也没能确认。

### 2.3 金融厅和日本银行 5 月 22 日的九项对策

这是文章里「向金融机构要求九项对策」的原文。文件名〈フロンティアAIによる脅威変化を踏まえた金融機関等の短期的な対応〉，令和 8 年 5 月 22 日，由金融厅四位局长级官员和日本银行理事联署，发给相关事业者的代表。期限写在脚注里：「大致以一个月为目标」。一手，已读（金融厅日文原文和日本银行英文版）。

| # | 原文标题 | 意思 |
| --- | --- | --- |
| ① | フロンティアAIへの対応を経営課題として扱う | 把它当成经营层的课题，不只是 IT 部门的事 |
| ② | 優先的に対応すべきサービス／ITシステムを特定する | 确定优先处理的服务和系统；支撑重要服务、从外部够得到的系统排最前 |
| ③ | 特定した資産の技術負債を解消しておく | 先还技术债：关掉不需要的端口、删掉多余的特权账号、补上没打的补丁、换掉停止支持的产品 |
| ④ | パッチ適用に係る人的リソースを追加する | 给打补丁和研判漏洞加人手 |
| ⑤ | ベンダーとの維持保守契約の内容を確認する | 确认和供应商的维保合同覆盖打补丁，包括夜间和节假日 |
| ⑥ | パッチ適用プロセスをリスクベースにする | 打补丁按风险排序：看影响，也看被利用的可能性；低分漏洞也在被利用 |
| ⑦ | パッチ適用以外の対策も強化する | 补丁之外的防护：虚拟补丁、防机器人、网络分段、特权账号的多因素认证、EDR |
| ⑧ | 優先サービス／ITシステムの停止に備える | 为停服做准备：把「主动停掉」作为应急选项，事先定好标准和步骤 |
| ⑨ | 外部との連携を維持・強化する | 保持并加强对外协作和信息共享 |

文件同时引用英国 AI 安全研究所的评估：目前还不能说前沿 AI 能攻破防守良好的 IT 系统。所以「把基本对策做扎实」仍然是第一位的。

### 2.4 日本政府的对策包 Project YATA-Shield

- 正式名称〈AI 性能の高度化を踏まえたサイバーセキュリティ対策の強化について ～Project YATA-Shield～〉，2026 年 5 月 18 日，由国家网络统括室等 14 个机构联名。它是一组政府措施加三份提醒通知，不是法律或标准。YATA 取自 "Yielding Advanced Threat Awareness with AI"。一手，已读。
- 文件点名的起因是 Anthropic 4 月 7 日公布的 Claude Mythos Preview 等前沿模型。
- 给关键基础设施运营者的通知列出的基本对策：资产管理、风险评估、漏洞管理、账号管理与认证与访问控制、**备份**、监视与分析、业务连续性计划、事件响应与恢复、供应链风险。
- 之后的两份通知和文章里的课题直接对应（一手，已读）：
  - 10 月 9 日：补丁不要拖，「包括不对互联网开放的内部服务器」；停用或删除不用的系统和功能，关闭不需要的端口；多因素认证；**用途结束的数据删除**；备份数据也要保护。
  - 11 月 5 日（网站和手机 App）：API 密钥、令牌、私钥、数据库连接信息**不要写进源码或 App 包**，放在服务端；凭据只给最小权限，**设有效期并定期轮换**；在提交时和 CI 里做**密钥扫描**；给接口**限速**。还要求检查管理界面、调试端点、**开发和测试环境**能不能从外部够到。关于 AI 评估的结果：「要确认依据和妥当性，最终怎么处理由人确认」。
- 给个人的五条：强口令加多因素认证；不随手点链接；开通登录和支付通知；**更新系统、浏览器、App 和路由器固件**；有事找咨询窗口。

### 2.5 Anthropic 的 Claude Mythos Preview

- 4 月 7 日，Anthropic 发布〈Assessing Claude Mythos Preview's cybersecurity capabilities〉，并说明不打算普遍开放这个模型，只通过 Project Glasswing 向关键行业的防守方提供。一手，已读。日期和文章一致。
- 5 月 22 日的进展通报：约 50 家伙伴用它找到超过 1 万个高危或严重漏洞；瓶颈变成了「验证、披露和修补的速度」；在人工复核的 1,752 条高危发现里，90.6% 是真的。一手，已读。
- 10 月 7 日，Glasswing 并入三档的「网络验证计划」（防守、红队、专项）。二手：SecurityWeek；官方帮助页已读。

对 Athena 的意义：修补跟不上发现，是双方都承认的瓶颈。所以要有「先修哪几件」的排序，而不是一张越来越长的清单。

### 2.6 OpenAI 的 Daybreak、GPT-5.6-Cyber 和三个指标

OpenAI 官网的几篇原文在调研时拒绝了自动抓取，所以这一节多数是二手来源，逐条标明。

| 文章里的说法 | 核实情况 |
| --- | --- |
| Sophos 用它调查攻击，AI 处理的案件平均响应时间从约 38 分钟降到 89 秒 | OpenAI 自己的客户案例页有这组数字（10 月 9 日），并写明 52% 的案件在分析师设定的边界内由 AI 端到端处理。这是厂商自述；多家报道提醒，89 秒只是 AI 处理的那部分案件的平均值 |
| 9 月 3 日宣布 10 亿美元的使用补助，面向地方银行、水务、电力、自治体 | 二手：Help Net Security（9 月 4 日）。补助是抵扣 OpenAI 自家产品的额度；先在美国开始，「几周内扩展到伙伴国家」。日本是否在内，和文章一样，没有查到 |
| 内部「Defense Factory」的三个指标：动态验证后的误报率 0.81%、负责人接受率 90.6%、修正被撤回的比例 0.53% | 只在一篇第三方分析里找到同样的数字，没能对上 OpenAI 的原文 |
| GPT-5.6-Cyber 完成 95% 的高级网络安全课题，开着安全措施的普通版只有 1.5% | 只有二手报道；原文没能打开 |
| Daybreak 分 Blue 和 Red 两档；Codex Security Cloud 9 月 29 日起默认带 Blue | 二手报道一致；原文没能打开 |

### 2.7 权威指引里能核对的门槛

- 美国 CISA 6 月 10 日发布 BOD 26-04〈Prioritizing Security Updates Based on Risk〉，取代了以前「已被利用漏洞两周内修」和「严重 15 天、高危 30 天」的两份指令。新规按四个因素定期限：资产是否对外暴露、是否在「已知被利用漏洞」目录里、能否自动化利用、技术影响。期限在 3 天到 60 天之间。指令正文是一手已读；期限表是一张图，没能读到，分档来自两家厂商一致的解读（多数已被利用的漏洞 14 天，最长 60 天）。
- CISA 的 BOD 23-01 要求联邦机构每 7 天做一次自动化资产发现。
- 这些是给机构的要求，不是给个人的法规。Athena 借用其中的数字做评级的参考线，并在界面上说明出处。

## 3. 课题怎么变成功能

### 3.1 文章里的课题

| 文章里的课题 | Athena 的回答 | 它不做什么 |
| --- | --- | --- |
| AI 找的是没人盯的后门和窗户 | **后门和窗户盘点**：列出这台电脑自己的监听端口和进程名，分成远程接入、文件共享、数据库、管理接口、模型服务、开发环境等，按「影响 × 被够到的可能」排序 | 不连接任何端口，不探测别的机器，不读防火墙规则 |
| 补丁被推迟的地方最先出事 | **补丁读数**：等待安装的更新数、上一次装更新的时间、更新等了多久、自动更新开没开 | 不联网检查，不安装任何东西 |
| App 里的凭据会被取出来；要限速，要管权限和有效期 | **凭据检查**：密钥只在服务端、没进网页、别的账户读不到、九十天内换过、源码里没有密钥样子的字符串。**接口次数限制**：超过上限返回 429 | 看不到服务商那边给密钥的权限范围，会提醒你去控制台确认 |
| 放在线上的备份也被加密了 | **账本备份**：一致性快照、sha256 清单、恢复演练、可选加密；会指出「备份和账本在同一块盘上」和「备份盘还插着」 | 只备份 Athena 自己的账本，不替你备份整台电脑 |
| 过了保存期限的数据要删 | **保留期读数**：数出超过期限的记录；删除要在终端里显式确认 | 不自动删 |
| 管理员账号泄露，没有多因素认证 | **远程登录读数**：SSH 是否只凭口令就能登录、远程桌面是否在监听 | 不尝试登录任何东西 |
| 没有 EDR 和 24 小时监控 | **无页面值守**：服务每分钟自己读一次本机断路器；**值守记录**按小时记；**诱饵文件**被改写、删除、改名时马上报 | 诱饵文件只是绊线，挡不住任何东西 |
| 一个人同时打几十家 | 遥测规则 `campaign-many-at-once`：你报告「同一时间好几个入口被碰」时，Athena 认得出，并落到已有的「轮换非人身份」这一刀 | 不新增动作 |
| 第一次用 AI 点检会冒出大量弱点 | 体检末尾的「先做这几件」最多三件；安全审计的线索仍然写成待决提案，由人决定 | 不替人做决定 |
| OpenAI 用三个数管理质量 | **防守质量的三个数**，用 Athena 自己的记录算：验证时驳回、人采纳、事后回滚 | 不到五个样本不算比例 |

### 3.2 九项对策，对一台个人电脑意味着什么

九项是写给金融机构的。有些对个人没有对应物，这里如实写出。

| # | 对策 | Athena 里对应的东西 |
| --- | --- | --- |
| ① | 当成经营课题 | 你就是经营层。体检给你「先做这几件」，决定权在你 |
| ② | 确定优先系统 | 后门和窗户盘点的排序 |
| ③ | 还技术债 | 盘点里对外开着却不用的服务；补丁读数。多余的特权账号：本机断路器会报新出现的账户，但不盘点已有的 |
| ④ | 加人手 | 没有对应物 |
| ⑤ | 确认维保合同 | 没有对应物 |
| ⑥ | 按风险打补丁 | 补丁评级里的 14 天和 60 天两条线。Athena 不逐个对照漏洞编号 |
| ⑦ | 补丁之外的防护 | 前置守卫和次数限制；远程登录读数；诱饵文件和无页面值守 |
| ⑧ | 为停服做准备 | 已有的杀开关；账本备份和恢复演练 |
| ⑨ | 对外协作 | 没有对应物。Athena 不订阅任何外部情报 |

## 4. 新功能

### 4.1 基本功体检的十项

每一项都是一个读数、一个评级（好、留意、要处理、读不到）和一个下一步。

| 项目 | 读什么 | 什么时候「要处理」 |
| --- | --- | --- |
| 后门和窗户 | Linux 用 `ss -ltnp`，Windows 用 `Get-NetTCPConnection` 加进程名；UDP 只看常见 VPN 端口 | 有远程接入、文件共享、数据库或管理接口对所有网络接口开放 |
| 补丁 | Debian/Ubuntu 读 apt 的本机缓存和 dpkg 日志；Windows 读已安装更新的记录和更新代理的本机缓存 | 两个月没装过更新；或安全更新等了超过 14 天 |
| 凭据的权限和有效期 | `.env` 的密钥名、文件权限、修改时间；构建产物里有没有密钥的值；源码里有没有密钥形状的字符串 | 密钥进了网页或源码；别的账户读得到 `.env`；`.gitignore` 没忽略它 |
| 接口的次数限制 | 前置服务器的自述 | 不会「要处理」；没检测到前置守卫时是「留意」 |
| 远程登录怎么锁 | SSH 的配置文件；Windows 远程桌面的网络级认证开关 | 远程登录对所有接口开放，而且只凭口令 |
| 隔离的备份 | 账本里的备份记录；备份文件夹和账本是不是同一块盘；介质现在是否在线 | 没有备份；一个多月没备份；恢复演练没通过 |
| 过期数据 | 审计账本和体检历史里超过保留期的行数 | 不会「要处理」；有过期记录时是「留意」 |
| 勒索的早期信号 | 诱饵文件的哈希 | 有诱饵文件被改写、删除或改名 |
| 值守 | 按小时的读数记录 | 过去 24 小时没有任何读数 |
| 防守质量的三个数 | 审计运行的记录和审计账本 | 只报数，不评好坏 |

评级用到的数字：一个多月没更新是 35 天；「要处理」是 60 天；安全更新等待超过 14 天；密钥 90 天没换；备份 7 天和 30 天。14 天和 60 天取自 CISA BOD 26-04 的期限范围，其余是 Athena 自己定的，都写在代码开头，可以改。

### 4.2 接口的次数限制

`scripts/serve.cjs` 是每个请求的必经之门。上一版它已经有回环 Host 守卫；现在多了一道滑动窗口限速（`scripts/rate-limit.cjs`）：

| 类别 | 计入什么 | 每分钟上限 |
| --- | --- | --- |
| 接口 | `/api/` 下的所有请求 | 600 |
| 写入 | 所有会改状态的请求 | 120 |
| 敏感 | 杀开关和治理接口的写入 | 20 |

超过上限返回 429，并在 `Retry-After` 里说等多少秒。被拒的请求不占名额。正常使用远低于上限：页面的值守轮询每分钟 3 次。

### 4.3 无页面值守

以前只有开着 Athena 的页面，本机断路器才会读数。现在服务每分钟向自己的值守接口要一次读数。这个内部请求带一个只有本进程知道的随机令牌，不占限速名额：否则一次写入洪泛就能把值守挤掉，而那正是最需要值守的时候。没有页面时发现的事，会在页面下一次轮询时说出来，只说一次。`ATHENA_HEADLESS_WATCH=0` 可以关掉。

### 4.4 诱饵文件

Athena 在每个受看护的文件夹里放两个小文件，名字一个排在最前（`!athena-canary-do-not-edit.docx`），一个排在最后（`~athena-canary-do-not-edit.xlsx`），记下它们的 sha256，每次值守读数都看一眼。文件被改写、被删除或被改名，而文件夹还在，就算触发：账本上落一刀「隔离受损域」（记在演示账本上，不改这台电脑），暂停对外模型调用，并告诉你去看哪个文件夹。

默认只看 Athena 自己的状态目录，离你的文档太远。在 `.env` 里写 `ATHENA_CANARY_DIRS=/home/你/Documents,/home/你/Desktop` 才真正有用。整个文件夹够不到（比如移动硬盘拔了）不算触发。

它的局限要说清楚：只看得到自己所在的文件夹；知道文件名的程序可以绕开；你自己整理文件时也会碰到它。它是绊线，不是防护。

### 4.5 账本备份和恢复演练

`npm run basics -- backup` 做四件事：用 SQLite 的 `VACUUM INTO` 取一份一致的快照；写一份带 sha256 和各表行数的清单；把快照复制到临时目录，打开它，跑 SQLite 的完整性检查，核对行数；在账本里记一行。设了 `ATHENA_BACKUP_PASSPHRASE` 就用 scrypt 加 AES-256-GCM 加密，明文快照不会落到备份介质上。只保留最近 14 份，更早的 Athena 快照会被清掉，文件夹里别的文件不动。

备份记录留在账本里，所以备份盘拔掉之后，体检仍然知道上一次备份是什么时候、通没通过演练。

### 4.6 两条遥测规则

- `campaign-many-at-once`：「今天上午同一时间，我们好几个门店的 VPN 入口都出现了异常登录」这类报告，落到「轮换非人身份」。它需要三样同时出现：同时性、多个己方入口、被触达。「我们同时在好几个系统上做升级，一切正常」不会触发。
- 「备份被加密了，好几台服务器的文件后缀都变了」以前认不出来，现在落到「隔离受损域」。

### 4.7 怎么用

对话里：

| 你说 | Athena 做什么 |
| --- | --- |
| 「体检」「做个体检」「基本对策」 | 跑完整的十项，末尾给「先做这几件」 |
| 「盘点后门」「补丁情况」「有没有备份」「凭据情况」「值守情况」「防守质量」 | 只答那一项 |
| 「我明天要去医院体检」 | 这不是命令，交给普通对话 |
| 「备份被加密了，好几台服务器的文件后缀都变了」 | 这是报告，不是问备份情况；按遥测处理 |

终端里：

```bash
npm run basics                    # 完整体检
npm run basics -- item backup     # 只看一项
npm run basics -- backup          # 备份账本并做恢复演练
npm run basics -- verify          # 对最新的快照再做一次恢复演练
npm run basics -- prune           # 数一数过期记录；加 --yes 才删
npm run basics -- canary          # 看诱饵文件；canary reset 重新布置
```

控制台左栏多了「基本功体检」页（`/basics`），只读，显示最近一次体检、按优先级排好的监听端口表和账本备份记录。

`.env` 里的新设置（都可以不设）：

| 设置 | 作用 |
| --- | --- |
| `ATHENA_BACKUP_DIR` | 备份放哪里。指向另一块盘，最好是平时不插着的 |
| `ATHENA_BACKUP_PASSPHRASE` | 设了就加密备份，至少 12 个字符。口令要另外记好 |
| `ATHENA_CANARY_DIRS` | 额外放诱饵文件的文件夹，逗号分开，绝对路径 |
| `ATHENA_RETENTION_DAYS` | 审计账本保留多少天，30 到 3650，默认 180 |
| `ATHENA_HEADLESS_WATCH` | 设成 0 关掉无页面值守 |

## 5. 原理

1. **先基本功，后 AI。** 这是日本银行和金融厅文件的顺序，也是这次功能的顺序。体检的十项没有一项用到模型。
2. **只读自己。** 体检读的是这台电脑自己的状态。盘点端口用的是系统自己的列表，不向任何端口发包。
3. **叫名字才读。** 体检会读端口和进程名，所以只有你明确说「体检」或问某一项时才跑。无页面值守只做原本就在做的本机断路器读数，外加看 Athena 自己的诱饵文件。
4. **只留数量和名字。** 进程只留名字，不留命令行。密钥只留名字，值只在内存里比对。写进账本的是端口、类别、天数这类东西。
5. **读不到就说读不到。** 每一项都有「读不到」这个评级。没有前置守卫、没有 apt、配置文件打不开，都会照实说，不会当成「好」。
6. **不替你动手。** 体检不关端口、不装补丁、不删数据。删除过期记录要你在终端里加 `--yes`。
7. **动作清单不变。** 诱饵文件触发时用的是已有的「隔离受损域」，遥测规则落到的是已有的模块。十五个已签名动作没有变成十六个。

## 6. 架构

```mermaid
flowchart TB
  subgraph door["scripts/serve.cjs：每个请求的必经之门"]
    host["回环 Host 守卫：不是本机名就 403"] --> limit["次数限制：超过上限就 429"]
    limit --> next["Next.js 应用"]
    timer["每分钟一次的内部值守请求（带进程内随机令牌，不占限额）"] --> host
  end
  owner["你：对话里说「体检」，或终端里 npm run basics"] --> intent["parseIntent：basics 意图"]
  intent --> run["runBasics：十项读数"]
  run --> host2["本机只读：监听端口、补丁、SSH 配置、.env、构建产物"]
  run --> ledger[("SQLite 账本：PostureCheck、BackupRecord、AuditEvent")]
  run --> state["状态目录：诱饵清单、值守记录、更新等待起点"]
  next --> watch["值守分支：本机断路器 + 诱饵文件 + 值守记录"]
  watch --> canary{"诱饵文件被动过？"}
  canary -- 是 --> cut["已有的动作：隔离受损域（演示账本）+ 暂停对外模型调用"]
  canary -- 否 --> breaker["原有的断路器判定"]
  cut --> notice["页面下一次轮询时说出来"]
  backup["npm run basics -- backup"] --> snap["快照 + sha256 清单 + 恢复演练"] --> ledger
```

三条路互不依赖：体检是你叫的；值守是服务自己每分钟做的；备份是你在终端里做的。它们共用的只有账本和状态目录。

## 7. 模型

这次新增的功能**不使用任何大模型**。体检、限速、诱饵文件、备份和两条遥测规则全是确定性的代码，断网、没有模型时照常工作。

Athena 里模型用在哪里没有变，列在这里方便对照（详见 [MODEL-STACK.zh.md](MODEL-STACK.zh.md) 和 [MODELS-AND-DATA-FLOW.zh.md](MODELS-AND-DATA-FLOW.zh.md)）：

| 用途 | 用哪个模型 | 模型能决定什么 |
| --- | --- | --- |
| 闲聊回答 | 五席模型栈：本机 Ollama 上的 Qwen3，或你配了密钥的托管席位 | 只决定说什么；回答要过两道校验 |
| 给规则没认出的陈述提一个读法 | 只用本机 Ollama 席位 | 只能从固定类别里选，还要你回「确认」 |
| 安全审计的搜寻和验证 | 只用本机 Ollama 席位 | 只能给出「待验证」或「驳回」 |
| 注入判定 | 本机文本分类器 | 只输出「正常」或「注入」 |
| **基本功体检、限速、诱饵、备份** | **不用模型** | — |

这是有意的。文章里 OpenAI 那一半讲的是「用 AI 找漏洞」；日本银行那一半讲的是在那之前要做的事。Athena 的安全审计（[SECURITY-AUDIT.zh.md](SECURITY-AUDIT.zh.md)）对应前者，这一页对应后者。

## 8. 代码

| 文件 | 行数 | 做什么 |
| --- | --- | --- |
| `src/lib/os/basics/index.ts` | 315 | 汇总十项、排「先做这几件」、写账本、生成回复 |
| `src/lib/os/basics/exposure.ts` | 264 | 监听端口的读取、分类和排序 |
| `src/lib/os/basics/patch.ts` | 235 | 补丁读数、评级、更新等待计时 |
| `src/lib/os/basics/backup.ts` | 336 | 快照、清单、加密、恢复演练、备份状况 |
| `src/lib/os/basics/canary.ts` | 182 | 诱饵文件的布置、检查、重置、触发判定 |
| `src/lib/os/basics/credentials.ts` | 204 | `.env`、构建产物和源码的凭据检查 |
| `src/lib/os/basics/coverage.ts` | 112 | 值守的按小时记录 |
| `src/lib/os/basics/retention.ts` | 80 | 保留期读数和显式清理 |
| `src/lib/os/basics/metrics.ts` | 73 | 防守质量的三个数 |
| `src/lib/os/basics/remote-login.ts` | 143 | SSH 和远程桌面的设置读数 |
| `scripts/rate-limit.cjs` | 85 | 滑动窗口限速，纯函数 |
| `scripts/serve.cjs` | 154 | 前置服务器：Host 守卫、限速、无页面值守 |
| `scripts/basics.ts` | 155 | `npm run basics` |
| `scripts/self-check-basics.ts` | 331 | 这些功能的自检，125 条断言 |
| `src/app/(console)/basics/page.tsx` | 107 | 只读的控制台页面 |
| `src/app/api/bot/route.ts` | 改动 | 值守分支里加诱饵文件、值守记录、无页面通知；新增 basics 意图分支 |
| `src/lib/os/dot-mind.ts` | 改动 | `basics` 意图的识别 |
| `src/lib/os/triage.ts` | 改动 | `campaign-many-at-once` 规则；勒索报告的两条规则更宽 |
| `prisma/schema.prisma` | 改动 | 两张新表和一份迁移 |

## 9. 数据库和 ER 图

SQLite，一个文件。这次从八张表变成十张。新增的两张：

- **PostureCheck**：体检的每一项一行。`runId` 把同一次体检的十行串起来。`detail` 是 JSON，只有数量和名字。
- **BackupRecord**：每份快照一行。备份盘拔掉以后这一行还在，体检靠它知道备份的年龄。

```mermaid
erDiagram
  Tenant ||--o{ ModuleState : "tenantId"
  Tenant ||--o{ SensorReading : "tenantId"
  ModuleState ||..o{ Antibody : "moduleSlug，没有外键"
  ModuleState ||..o{ HoldoutCase : "moduleSlug，没有外键"
  ModuleState ||..o{ AuditEvent : "moduleSlug，没有外键"
  PostureCheck }o..|| AuditEvent : "每次体检记一行 basics_check，没有外键"
  BackupRecord }o..|| SystemState : "同一个账本文件的快照，没有外键"

  SystemState {
    int id PK "永远是 1"
    boolean killSwitch
    float fitness
    int catalogSize "永远是 15"
  }
  Tenant {
    string id PK
    string name
    string kind
  }
  ModuleState {
    string id PK "模块的 slug"
    string tenantId FK
    string status
    string gateReason
  }
  SensorReading {
    string id PK
    string tenantId FK
    string kind
    string metrics "JSON"
  }
  HoldoutCase {
    string id PK
    string moduleSlug
    boolean frozen
  }
  Antibody {
    string id PK
    string moduleSlug
    int version
    string actuator
    boolean active
  }
  AuditEvent {
    string id PK
    datetime at
    string actor
    string moduleSlug
    string action "新增 basics_check、retention_prune"
    string detail
  }
  GovernanceProposal {
    string id PK
    string kind
    string title
    string status
    boolean merged
  }
  PostureCheck {
    string id PK
    datetime at
    string runId "同一次体检的十行共用"
    string item "exposure、patch、backup 等十种"
    string status "ok、attention、action、unknown"
    int score "0、20、50、90"
    string summary "给人看的一句话"
    string detail "JSON：数量和名字"
  }
  BackupRecord {
    string id PK
    datetime at
    string fileName "athena-ledger-时间.db 或 .db.enc"
    string location "备份文件夹"
    string deviceId "备份时那块盘的设备号"
    boolean sameDevice "和账本是不是同一块盘"
    int bytes
    string sha256
    int rows "备份时各表行数之和"
    datetime verifiedAt "可空"
    boolean verifyOk "可空：还没演练过"
  }
```

八张旧表的完整字段见 [CODE-AND-DATA.zh.md](CODE-AND-DATA.zh.md)。

账本之外，状态目录（Linux 是 `~/.local/state/athena/`，Windows 是 `%LOCALAPPDATA%\athena\`）里多了四样东西：

| 文件 | 内容 |
| --- | --- |
| `canary.json` | 诱饵文件的路径、sha256、布置时间 |
| `canary/` | Athena 自己那一对诱饵文件 |
| `watch-beats.json` | 最近八天里每个小时的读数次数 |
| `patch-pending.json` | 更新从哪一刻开始等待 |

## 10. 目录树

只列和这次有关的部分，带 `+` 的是新增的，带 `~` 的是改过的。

```text
Athena/
├── .env.example                      ~ 新增五个可选设置
├── package.json                      ~ 新增 npm run basics
├── docs/
│   ├── AI-ERA-BASICS.{zh,en,ja}.md   + 这一页
│   └── GETTING-STARTED.{zh,en,ja}.md ~ 加了体检、备份和编程代理部署指南的链接
├── prisma/
│   ├── schema.prisma                 ~ PostureCheck、BackupRecord
│   └── migrations/20261116100000_basics/migration.sql   +
├── scripts/
│   ├── serve.cjs                     ~ Host 守卫 + 次数限制 + 无页面值守
│   ├── rate-limit.cjs                + 滑动窗口限速
│   ├── basics.ts                     + npm run basics
│   ├── self-check.ts                 ~ 调用下面这个
│   └── self-check-basics.ts          + 125 条断言
└── src/
    ├── app/
    │   ├── (console)/
    │   │   ├── layout.tsx            ~ 左栏加「基本功体检」
    │   │   └── basics/page.tsx       + 只读页面
    │   └── api/bot/route.ts          ~ 值守分支、basics 意图
    └── lib/os/
        ├── basics/                   + 十个文件，见第 8 节
        ├── dot-mind.ts               ~ basics 意图
        ├── triage.ts                 ~ 三条规则
        └── local-breaker.ts          ~ 导出状态目录
```

## 11. 测试

**自检**（`npm run check`）新增 125 条断言，不联网、不用模型，也不依赖跑它的机器：主机读数用样例文本代替，文件放在临时目录，账本用真账本的临时副本。它覆盖：两种系统的端口输出解析；补丁评级的每条线；密钥的值不出现在任何读数里；限速的假时钟测试；备份的写入、篡改一个字节后演练失败、加密和错口令；诱饵文件被改、被删、被改名和整个文件夹拔掉四种情况；保留期只有显式命令才删；整张体检表十项；对话意图和遥测规则。

**实机测试**在隔离的临时副本里做，有自己的账本和状态目录：

| 测什么 | 结果 |
| --- | --- |
| 体检用时（WSL 上的 Ubuntu） | 约 2 秒 |
| 外来 Host 访问开发端点 | 403，开发模式和生产模式都是 |
| 一口气发 125 次写入 | 120 次放行，5 次返回 429，带 `Retry-After` |
| 写入被限期间，服务自己的值守 | 照常读数；外部请求冒用内部标头仍是 429 |
| 没有页面，服务启动 20 秒后 | 值守记录已经写下 |
| 改写一个诱饵文件，没有页面 | 22 秒内发现；账本记了断路器命中；页面下一次轮询拿到这句话，再下一次不重复 |
| 备份并演练 | 147,456 字节、116 行的快照；sha256 一致、能打开、完整性检查通过、行数一致 |
| 加密备份，不给口令 | 说「没法演练恢复」，不记成演练失败 |
| Windows 11 真机上的两段只读读数 | 监听端口读数不到 1 秒，读到 92 个套接字，归并成 75 项；补丁读数 6 秒；远程桌面设置读得到 |

**留出集**：一位看不到匹配规则的独立代理写了一套测试句子，冻结后只跑一次。结果见本节末尾的更新。

**独立评审**：两位互不相干的评审分别从正确性和安全边界两个角度读了全部新代码。发现和处理见本节末尾的更新。

（这两段在评审完成后补上。）

## 12. 部署指南

### 12.1 自己动手

面向编程初学者的完整步骤在 [GETTING-STARTED.zh.md](GETTING-STARTED.zh.md)：装 Node.js、下载、安装依赖、第一次设置、启动、第一次对话。装好之后，对 Athena 说「体检」就是这一页的全部功能。

### 12.2 让编程代理替你装

如果你用编程代理，下面是三家的官方安装指南。命令以官方页面为准，这里列的是 2026-11-16 页面上的写法。

| 代理 | 官方指南 | 安装（macOS、Linux、WSL） |
| --- | --- | --- |
| Claude Code（Anthropic） | [快速上手](https://code.claude.com/docs/en/quickstart) · [安装细节](https://code.claude.com/docs/en/setup) | `curl -fsSL https://claude.ai/install.sh \| bash`，然后在项目目录里运行 `claude` |
| Codex（OpenAI） | [快速上手](https://learn.chatgpt.com/docs/quickstart) · [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) · [源码仓库](https://github.com/openai/codex) | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`，然后运行 `codex` |
| Muse Code（Meta） | [快速上手](https://dev.meta.ai/docs/quickstart) | `curl -fsSL https://dev.meta.ai/install.sh \| bash`，然后运行 `muse` |

几点提醒：

- Codex 的旧地址 `developers.openai.com/codex/...` 会跳转到 `learn.chatgpt.com`，两个都是 OpenAI 自己的域名。
- Muse Code 的官方域名是 `dev.meta.ai`。搜索结果里的 `musecodes.io` 在页脚写明自己是非官方的粉丝站；还有教程把安装地址印成了别的域名。只用 `dev.meta.ai`。
- Windows 上三家都另有 PowerShell 的安装命令，看各自的官方页面。
- 「从网上下载脚本直接执行」这种安装方式，执行前先确认地址是上表里的官方域名。

装好代理后，在一个空文件夹里把下面这段话交给它：

```text
请把 https://github.com/Victory963/Athena 的 defense-model-stack 分支克隆到当前目录，
按 docs/GETTING-STARTED.zh.md 的步骤安装依赖并运行 npm run setup，
然后运行 npm run check 确认自检通过，再运行 npm run basics 把体检结果读给我。
不要修改代码，不要提交或推送，不要把任何密钥写进文件。遇到要我决定的事先问我。
```

代理做的每一步你都可以在它的界面里看到并批准。不要把 API 密钥贴进对话；密钥只写进 `.env`。

### 12.3 让编程代理做完整的安全审计

用 Cloudflare 的 security-audit-skill 在沙箱里审计 Athena 自己的代码，再把结果导入 Athena，步骤在 [SECURITY-AUDIT.zh.md](SECURITY-AUDIT.zh.md)。Claude Code 加载技能的方式见[官方的技能文档](https://code.claude.com/docs/en/skills)。

## 13. 已知的限制

- **监听范围不等于暴露。**「对所有网络接口开放」说的是监听范围。防火墙或路由器有没有挡住它，Athena 不读。在 WSL 里，这个读数说的是 WSL 自己的网络，不是 Windows 主机的。
- **进程名只能读到自己账户的。** 别的账户的进程在 Linux 上读不到名字，分类只能靠端口号。
- **补丁读数不对照漏洞编号。** Athena 不知道哪个更新修的是已被利用的漏洞，所以用「等了多久」代替。Fedora、RHEL、macOS 上还没有补丁读数。
- **凭据的权限范围看不到。** 密钥在服务商那边能做什么，本机读不出来。
- **备份只管 Athena 的账本。** 整台电脑的备份要你自己做。Athena 判断「同一块盘」看的是设备号，网络盘和云同步文件夹它分辨不出来。
- **诱饵文件是绊线。** 见 4.4。
- **限速按来源地址计数。** Athena 只听本机，所有请求来自同一个地址，所以实际上是全局上限。
- **无页面值守要服务在跑。** 电脑关机或 Athena 没启动时没有值守。
- **留出集是一套句子，跑了一次。** 它说明这套句子上的表现，不能推广到所有说法。
- **调研的局限。** OpenAI 的原文没能打开；日本银行讲演的幻灯片没有公开；CISA 的期限表是图片；FBI 通告的原文没能打开。这些都在第 2 节逐条标明了。

## 14. 来源

韩国事件：
[Korea Herald](https://www.koreaherald.com/article/10892290) ·
[Korea Times](https://www.koreatimes.co.kr/business/banking-finance/20261002/shinhan-kb-kookmin-data-breaches-raise-concerns-over-ai-powered-cyberattacks) ·
[路透社稿件转载](https://www.globalbankingandfinance.com/crowdstrike-china-based-suspect-used-ai-tools-south-korean/) ·
[CrowdStrike 报告](https://www.crowdstrike.com/en-us/blog/unknown-threat-actor-uses-artex-to-target-south-korean-finance/) ·
[韩国金融委员会新闻稿的全文转载](https://www.ikbn.news/news/article.html?no=215573) ·
[BleepingComputer 对 FBI 通告的报道](https://www.bleepingcomputer.com/news/security/fbi-warns-artex-ai-hacking-tool-is-powering-global-cyberattacks/)

日本银行和金融厅：
[Security Days Fall 2026 东京场次表](https://f2ff.jp/event/secd/2026-fall/tokyo/session) ·
[金融厅发布页](https://www.fsa.go.jp/news/r7/sonota/20260522-5/20260522.html) ·
[金融厅原文 PDF](https://www.fsa.go.jp/news/r7/sonota/20260522-5/01.pdf) ·
[日本银行发布页](https://www.boj.or.jp/finsys/release/frel260522a.htm) ·
[日本银行英文版 PDF](https://www.boj.or.jp/en/finsys/release/data/frel260615a.pdf)

日本政府：
[YATA-Shield 正文](https://www.cyber.go.jp/pdf/press/20260518_AI_CS_Package.pdf) ·
[给关键基础设施运营者的通知](https://www.cyber.go.jp/pdf/press/20260518_AI_CS_Critical_Infrastructure.pdf) ·
[10 月 9 日通知](https://www.cyber.go.jp/pdf/press/taiou.pdf) ·
[11 月 5 日通知](https://www.cyber.go.jp/pdf/press/261105_taiou.pdf) ·
[给个人的一页纸](https://www.cyber.go.jp/pdf/tokusetsu/for_individuals.pdf) ·
[11 月 6 日紧急对策包](https://www.cas.go.jp/jp/seisaku/cybersecurity_kakuryokaigi/pdf/countermeasure.pdf)

Anthropic 和 OpenAI：
[Mythos Preview 的评估](https://www.anthropic.com/research/mythos-preview) ·
[Glasswing 进展通报](https://www.anthropic.com/news/glasswing-initial-update) ·
[网络验证计划](https://support.claude.com/en/articles/14604842-cyber-verification-program) ·
[SecurityWeek](https://www.securityweek.com/anthropic-introduces-3-tier-cyber-verification-program-for-ai-access/) ·
[OpenAI 的 Sophos 案例](https://openai.com/index/sophos/) ·
[Help Net Security](https://www.helpnetsecurity.com/2026/09/04/openai-daybreak-frontline-defenders-access/) ·
[对 Defense Factory 的第三方分析](https://kenhuangus.substack.com/p/openais-defense-factory-turns-vulnerability)

美国 CISA：
[BOD 26-04](https://www.cisa.gov/news-events/directives/bod-26-04-prioritizing-security-updates-based-risk) ·
[BOD 23-01](https://www.cisa.gov/news-events/directives/bod-23-01-improving-asset-visibility-and-vulnerability-detection-federal-networks) ·
[已知被利用漏洞目录](https://www.cisa.gov/known-exploited-vulnerabilities-catalog)

Athena 用到的全部资料和开源资源见 [SOURCES.zh.md](SOURCES.zh.md)。
