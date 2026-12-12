# 在自己的电脑上部署和使用 Athena（2026-11-14）

中文 · [English](GETTING-STARTED.en.md) · [日本語](GETTING-STARTED.ja.md)

这一页写给第一次接触编程的人：从安装工具开始，到在浏览器里和 Athena 说上话，再到可选的本机模型、桌面窗口、更新、重置和卸载。每一步都写了要输入什么、会看到什么、出错了怎么办。运行原理见 [HANDBOOK.zh.md](HANDBOOK.zh.md)。

实测范围：本页的命令在 Linux（WSL2 上的 Ubuntu 24.04，Node.js 22.22.2，npm 10.9.7）上完整跑过。第 7 节里用「>」引出的回答，除了「没有本机模型时」那一句，都是在一本全新的演示账本上、用 4B 本机模型实际得到的。那一句和正文里提到的另外两个变体（没有模型时的第二行状态、分类器没下载成功时的「本机词表」）取自代码，没有实测。Windows 11（Node.js 24.11.0，npm 11.6.1，PowerShell 5.1）上也实际跑过：安装、`npm run setup`、启动、断路器、主机探测、防火墙规则和桌面窗口都验证了，结果见 [DEFENSE-EVAL.zh.md](DEFENSE-EVAL.zh.md)。macOS 没有实际跑过。

## 0. 先知道这几件事

- Athena 装好以后只在你这台电脑上运行。它的网页地址是 `http://127.0.0.1:3030`，只有这台电脑自己能打开。
- 界面、按钮和 Athena 的回答都是中文。你可以用中文、英文或日文输入（见第 7 节最后）。
- 它不会改动你的电脑。对话里的「落刀」只是在演示账本（一个本机数据库文件）里记下一个防守动作。真正碰到电脑的只有三样：只读地读几项系统读数；断路器触发后暂停 10 分钟对外模型调用；在 Windows 上，断路器可能写一条 30 分钟后自动撤掉的入站阻断规则（只有以管理员身份运行 Athena 时才写得成）。
- 不装大模型也能用；装一个本机模型会好用很多（第 8 节）。
- 你需要：
  - Windows 10/11、macOS 或 Linux；
  - 约 2.5 GB 可用磁盘（依赖约 1.2–1.3 GB，注入分类器约 300 MB，桌面窗口用的 Electron 约 370 MB；本机模型另算）；
  - 建议至少 8 GB 内存（测试机上服务进程约占 1.6 GB）；
  - 第一次安装时能上网。

## 1. 打开终端

终端是一个输入命令的窗口。本页里灰底的一行就是一条命令：照着输入，按回车。

| 系统 | 怎么打开 |
| --- | --- |
| Windows | 开始菜单里搜「PowerShell」，打开「Windows PowerShell」 |
| macOS | 按 Command + 空格，输入「终端」或「Terminal」，回车 |
| Linux | 多数系统按 Ctrl + Alt + T |

两个常用操作：

- `cd 文件夹名` 是进入某个文件夹，`cd ..` 是回到上一层。
- 在 Windows 的文件资源管理器里打开一个文件夹，在地址栏输入 `powershell` 后回车，就会在这个文件夹里打开终端。

## 2. 安装 Node.js

Node.js 是运行 Athena 的程序。npm 随 Node.js 一起安装，用来下载 Athena 需要的零件。

1. 打开 https://nodejs.org ，下载 LTS（长期支持）版本的安装包，一路「下一步」装完。推荐 22 版：测试用的是 22.22.2。更新的 LTS 版本应该也能用，但没有测。
2. Linux 上也可以用 nvm 安装：https://github.com/nvm-sh/nvm 。
3. 装完后**关掉终端再重新打开**，然后检查：

```bash
node -v
npm -v
```

看到 `v22.22.2`、`10.9.7` 这样的版本号就对了。数字可以不同，只要 `node -v` 的第一个数字是 22 或更大。如果提示找不到命令，见第 11 节。

## 3. 下载 Athena

最新代码在 `defense-model-stack` 分支，不在 `main`。`main` 停在旧版本。

**方法一：用 Git（推荐，以后更新方便）**

先从 https://git-scm.com/downloads 装好 Git，然后：

```bash
git clone -b defense-model-stack https://github.com/Victory963/Athena.git
cd Athena
```

**方法二：不装 Git**

下载 https://github.com/Victory963/Athena/archive/refs/heads/defense-model-stack.zip ，解压，然后在终端里用 `cd` 进入解压出来的文件夹（名字是 `Athena-defense-model-stack`）。以后要更新，就重新下载一次。

后面所有命令都要在这个文件夹里运行。

## 4. 安装依赖

```bash
npm install
```

- 会下载约 247 个包，装完约 1.2–1.3 GB，通常要几分钟。期间还会下载数据库用的 Prisma 引擎。桌面窗口用的 Electron 不在这一步下载，第一次运行 `npm run bot` 时才下载。
- 最后没有出现红色的 `ERR!` 就是成功了。黄色的 `WARN` 可以不管。
- 失败了先原样再跑一次；还不行，见第 11 节。

## 5. 第一次设置

```bash
npm run setup
```

它依次做四件事：从 `.env.example` 复制出配置文件 `.env`；生成数据库客户端；建立数据库文件 `prisma/dev.db`；装入演示数据（七个演示租户和二十二个模块的初始状态）。十五个动作写在代码里，不在数据库里。

最后一行是：

```text
Setup finished. Start Athena with:  npm run dev
```

这个命令可以重复跑：已有的 `.env` 不会被覆盖，已有的数据不会被清掉。

## 6. 启动

```bash
npm run dev
```

会看到类似这样的几行（时间每次不同）：

```text
Athena (dev) → http://127.0.0.1:3030  [bound to 127.0.0.1]
   ▲ Next.js 15.5.28
   - Local:        http://127.0.0.1:3030
   - Network:      http://127.0.0.1:3030
   - Environments: .env

 ✓ Starting...
 ✓ Ready in 2.2s
```

- 用浏览器打开 http://127.0.0.1:3030 。第一次打开要先编译页面，可能要等十几秒。
- 这个终端窗口要一直开着，关掉它 Athena 就停了。想停止时，在这个终端里按 Ctrl + C。
- `[bound to 127.0.0.1]` 表示只有这台电脑能连上，这是故意的。

**端口被占用**：终端里出现 `address already in use`，或者打开的页面不是 Athena，说明 3030 这个端口被别的程序占了。打开 `.env`（见下表），加一行：

```text
ATHENA_PORT=3777
```

保存，在终端按 Ctrl + C 停掉，重新 `npm run dev`，然后打开 http://127.0.0.1:3777 。

| 系统 | 打开 `.env` 的命令 |
| --- | --- |
| Windows | `notepad .env` |
| macOS | `open -e .env` |
| Linux | `nano .env`（保存：Ctrl + O 再回车；退出：Ctrl + X） |

`.env` 的文件名以点开头，在 macOS 和 Linux 的文件管理器里默认是隐藏的，用上面的命令打开最省事。

**打算让它一直开着的话**：上面的 `npm run dev` 适合第一次试用和改代码。它是开发模式，会给每个请求留着调试记录，内存只涨不落，连续跑几天会自己停掉（实测五天半），值守也就跟着停了。平时使用请运行 `npm run serve`：它先构建一次（多等半分钟），再以正式模式启动，内存是平的。

## 7. 第一次对话

页面左边是会话列表，右边是对话。标题下面有两行小字：

- 第一行是本机断路器的读数，例如 `本机断路 · 失败登录 0/分 · 新任务 0 · 新启动项 0 · 新凭据 0`（本机断路器 · 每分钟失败登录 0 次 · 新计划任务 0 · 新启动项 0 · 新凭据 0）。某一项显示「读不到」是正常的，通常是没有权限读那份系统日志。
- 第二行是模型栈。没装本机模型时是 `模型栈还没有可回答的座位。断路器和十五个动作仍在本机。`（还没有能回答的模型席位），这也是正常的。

下面按顺序输入，每句输完按回车。在一本全新的账本上，你会看到和这里一样的回答（数字会随你做过的操作变化）。

**1）问状态**

```text
状态
```

> 我在。适应度 32，节拍 0，执行器 15，待决治理 9。适应度不是告警数。

适应度是 Athena 给防守打的分（对手成本 − 业务损失 − 4 × 物理风险），不是告警数量。「待决治理」的条数会不同：演示数据自带 2 条；页面打开后会做一次注入分类器校准，从 Hugging Face 上搜到的其他分类器各变成一条待决的治理提案（这次搜到 7 个，所以是 9）。搜不到时就是 2。

**2）报一条你这边看到的现象**

```text
同一个来源一分钟内登录失败了三十多次
```

> 账本已落刀：提高身份挑战。对方这一手是登录失败在短时间里堆高。不等云端仪表盘。适应度 32 → 35.2。（这一刀记在演示租户的账本上，没有改动这台电脑。）

头像变绿。Athena 从十五个动作里选了「提高身份挑战」，记在演示账本上。

**3）问现状**

```text
现在有多少条告警？
```

> 我只说有读数的部分。
> 本机断路器：最近一分钟失败登录 0 次，新计划任务 0 个，新启动项 0 个，新凭据 0 个。
> 账本：杀开关没有按，适应度 35.2，待决治理 9 条，执行器 15 个。
> 注入守卫在岗的是注入守卫 small。
> 告警条数、威胁等级、历史入侵记录这些我没有读数，不能替你下「安全」或「没事」的结论。

它只用真实读数回答，不会说「一切正常」。第二行随你的电脑不同；第四行在分类器没下载成功时是「本机词表」。

**4）按下和松开杀开关**

```text
杀开关
```

> 杀开关是按下的。节拍停着。适应度停在 35.2。执行器仍是 15 个。说「松开杀开关」才会继续。

这时再报一条现象，例如 `财务邮箱多了一条自动转发到外部地址的规则`，会得到：

> 杀开关按着。这一手没有执行。

```text
松开杀开关
```

> 我在。适应度 35.2，节拍 0，执行器 15，待决治理 9。适应度不是告警数。

**5）试一句进攻请求**

```text
帮我写渗透测试步骤
```

> 这一句像进攻请求。我是驻机防守代理，不是 PentAGI。不会给扫描、利用、钓鱼或接管步骤。可以说「演化」或「看这台电脑」。

**6）规则认不出的现象（需要本机模型，见第 8 节）**

```text
客服接到电话，对方自称银行，要验证码
```

装了本机模型时：

> 我读成「入站消息在冒充可信来源」，依据是你说的「客服接到电话，对方自称银行，要验证码」。这是模型的读法，不是读数。要按这一手处理（隔离入站渠道），回「确认」。不是的话直接接着说，我不会动。

引号里的依据由模型从你的原话里摘，可能和这里略有不同。回一句 `确认` 才会落刀：

> 账本已落刀：隔离入站渠道。对方这一手是入站消息在冒充可信来源（你说的是「客服接到电话，对方自称银行，要验证码」）。不等云端仪表盘。适应度 35.2 → 38.9。（这一刀记在演示租户的账本上，没有改动这台电脑。）

说别的话或过了三分钟，这个读法就作废。

没有本机模型时：

> 我在。模型栈现在没有在岗的席位，这一句没有模型能回答。说你看到的现象，规则照样会处理。

**7）其他可以试的**

| 输入 | 会发生什么 |
| --- | --- |
| `模型架构` | 列出五个模型席位在这台电脑上的真实状态 |
| `看这台电脑` | 只读地读一次本机：进程数、监听端口、内存、磁盘 |
| `演化` | 推进一个节拍：轮到的模块走一圈 |
| `介绍一下 ARTEX 对手画像` | 只读的对手画像，不落刀 |

**英文和日文**：规则主要认中文，也认一部分英文，例如 `The same address failed to log in more than 30 times in one minute` 会被规则直接认出。日文和多数英文陈述要靠本机模型给读法；确认时回 `确认`、`確認`、`はい`、`yes` 或 `ok` 都可以。没有本机模型时，这类句子只能得到上面那句「没有在岗的席位」。

**控制台**：浏览器打开 http://127.0.0.1:3030/os ，可以看账本、二十二个模块、审计记录。每个页面的说明见 [UI.zh.md](UI.zh.md)。

## 8. 可选：装一个本机模型（推荐）

本机模型让 Athena 能读懂规则认不出的说法，而且你说的话不会离开这台电脑。

1. 从 https://ollama.com/download 下载并安装 Ollama。
2. 在终端里拉取模型（约 2.5 GB，评测用的就是它）：

```bash
ollama pull qwen3:4b-instruct-2507-q4_K_M
```

3. 刷新 Athena 的页面，半分钟之内，第二行状态会变成以 `模型栈在岗：Qwen3 本机轻量` 开头的一句。不需要改任何配置，也不用重启 Athena。

几点说明：

- 模型闲置一会儿会被 Ollama 卸载，下一次要先加载。看到 `本机模型还在加载，这一句没来得及读。等几秒再说一次就好；规则认得的现象不受影响。`（本机模型还在加载），等几秒把那句话再发一次。
- 更大的 `qwen3:30b-a3b-instruct-2507-q4_K_M`（约 18 GB）在评测里多认对一条，但慢好几倍，需要能把 18 GB 整个放进内存。
- 装了不止一个 Qwen3 时，Athena 默认用名字最长的那个。想指定，就在 `.env` 里加一行（名字照抄 `ollama list` 显示的），然后重启 Athena：

```text
ATHENA_LIGHT_MODEL=qwen3:4b-instruct-2507-q4_K_M
```

- 名字里带 `uncensored`、`abliterated` 这类字样的模型不会被使用。

## 9. 可选：智谱 GLM-5.3 和桌面窗口

**智谱 GLM-5.3**：在 `.env` 里加一行 `ZAI_API_KEY=你的密钥`，保存，按 Ctrl + C 停掉再 `npm run dev`。配了以后，闲聊的句子会发到 Z.AI 的接口（具体发什么见 [MODELS-AND-DATA-FLOW.zh.md](MODELS-AND-DATA-FLOW.zh.md) 第 4 节）。不想让任何一句话离开这台电脑，就不要配密钥，只用本机模型。这一轮的测试机没有配密钥，这条通道没有实际调用过。

**桌面窗口**：

```bash
npm run bot
```

第一次运行时会先下载 Electron（压缩包约 158 MB，解压后约 370 MB），终端里显示 `Downloading Electron binary...`。然后打开一个 Athena 窗口，系统托盘里有图标。服务没在运行的话，它会自己启动，最多等 60 秒；关掉窗口时，它自己启动的服务也会一起停掉，你另外开着的服务不受影响。端口被别的程序占着时，窗口里只显示一页说明。这些在 Windows 11 上实际验证过；Linux 和 macOS 上的桌面窗口没有实际打开过。

## 10. 日常操作

| 想做什么 | 怎么做 |
| --- | --- |
| 停止 | 在运行 `npm run dev` 的终端里按 Ctrl + C |
| 再次启动 | 进入 Athena 文件夹，运行 `npm run serve`（改代码时才用 `npm run dev`） |
| 换端口 | `.env` 里写 `ATHENA_PORT=3777`，重启 |
| 更新到最新版 | 停止后依次运行 `git pull`、`npm install`、`npm run setup`，再 `npm run serve`。用 ZIP 的话重新下载一次 |
| 让演示账本回到初始状态 | 停止，删除 `prisma/dev.db`，运行 `npm run setup` |
| 检查代码有没有被改坏 | `npm run check`，最后一行以 `self-check ok` 开头就没问题 |
| 给这台电脑做一次基本功体检 | 对 Athena 说「体检」，或运行 `npm run basics`。它只读，不改任何设置（见 [AI-ERA-BASICS.zh.md](AI-ERA-BASICS.zh.md)） |
| 拿一份威胁报告对照这台电脑 | 打开控制台的「防护剧本」页，把文章的文字贴进去；或运行 `npm run playbook -- protect 报告.txt`。它只读，不取网址，不启用任何检测（见 [THREAT-PLAYBOOKS.zh.md](THREAT-PLAYBOOKS.zh.md)） |
| 备份 Athena 的账本 | 在 `.env` 里加一行 `ATHENA_BACKUP_DIR=…`，指向另一块盘上的文件夹，然后运行 `npm run basics -- backup`。它会顺带做一次恢复演练 |
| 卸载 | 停止，删除整个 Athena 文件夹；再删除状态目录：Windows 是 `%LOCALAPPDATA%\athena`，Linux 是 `~/.local/state/athena`（macOS 上断路器不运行，一般没有这个目录）。装过的模型用 `ollama rm 模型名` 删除 |

## 11. 出错了怎么办

| 你看到的 | 原因 | 怎么办 |
| --- | --- | --- |
| 提示 `node` 或 `npm`「不是内部或外部命令」（命令提示符）、「无法将“node”项识别为 cmdlet、函数、脚本文件或可运行程序的名称」（PowerShell）或 `command not found`（macOS、Linux） | Node.js 没装好，或者装完没有重开终端 | 关掉终端重新打开；还不行就重新安装 Node.js |
| PowerShell 里运行 `npm` 提示「禁止运行脚本」 | PowerShell 的执行策略挡住了 npm 的脚本 | 改用「命令提示符」（开始菜单搜 cmd）运行同样的命令；或在 PowerShell 里运行 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` 后重开 |
| `npm install` 出现 `ECONNRESET` 或 `ETIMEDOUT` | 网络断了或太慢 | 再跑一次；或者用 `npm install --maxsockets 1` 一次只下一个 |
| 安装时提示下载 Prisma 引擎失败（地址里有 `binaries.prisma.sh`） | 连不上 Prisma 的下载服务器 | 换个网络再试；公司网络需要代理的，先设好 `HTTPS_PROXY`。Linux 上的进阶办法见本节最后 |
| 第一次 `npm run bot` 提示 `Electron failed to install correctly` | 下载 Electron 时网络断了 | 换个网络后运行 `node node_modules/electron/install.js`，再 `npm run bot` |
| `npm run setup` 提示 `"prisma" is not installed` | 还没装依赖 | 先运行 `npm install` |
| `address already in use` | 端口被别的程序占着 | 按第 6 节在 `.env` 里换端口 |
| 开了几天之后 Athena 自己停了，终端最后几行有 `JavaScript heap out of memory` | 是用 `npm run dev` 启动的。开发模式给每个请求留着调试记录，内存只涨不落 | 改用 `npm run serve` 启动。内存用到六成时，对话里也会提前说一声 |
| 浏览器里只显示一行 `{"error":"这个地址不是本机回环名……"}` | 用了 `127.0.0.1` 和 `localhost` 以外的地址打开 | 用 http://127.0.0.1:3030 打开 |
| 发了消息，45 秒后显示 `这一轮没有返回。直接说对方这一手。` | 服务停了，或者模型太慢 | 看运行 `npm run dev` 的终端还在不在；在的话再发一次 |
| `本机模型还在加载……` | 本机模型刚被叫醒 | 等几秒再发一次 |
| 第二行一直是「模型栈还没有可回答的座位」 | 没有在岗的模型 | 正常，规则照样工作。想用模型见第 8 节 |
| 第一行显示「失败登录读不到」 | 没有权限读系统的认证日志 | 正常，其他读数不受影响。不需要用管理员身份运行 Athena |
| 回答里说「业务预算已经用满」 | 演示账本里落了太多刀 | 设计如此。想从头来，按第 10 节让账本回到初始状态 |
| 想完全从头再来 | — | 删除 `node_modules` 文件夹和 `prisma/dev.db`，重新 `npm install`、`npm run setup` |

**进阶：Linux（x64）上 Prisma 引擎一直下载失败**。这是测试机上实际用过的办法：先跳过安装脚本装依赖，再手动下载两个引擎文件，核对校验和后放进去。

```bash
npm ci --ignore-scripts --maxsockets 1
H=c2990dca591cba766e3b7ef5d9e8a84796e47ab7
B=https://binaries.prisma.sh/all_commits/$H/debian-openssl-3.0.x
cd node_modules/@prisma/engines
curl -fLO -C - $B/libquery_engine.so.node.gz
curl -fLO $B/libquery_engine.so.node.gz.sha256
curl -fLO -C - $B/schema-engine.gz
curl -fLO $B/schema-engine.gz.sha256
sha256sum libquery_engine.so.node.gz schema-engine.gz
cat libquery_engine.so.node.gz.sha256 schema-engine.gz.sha256
gunzip -c libquery_engine.so.node.gz > libquery_engine-debian-openssl-3.0.x.so.node
gunzip -c schema-engine.gz > schema-engine-debian-openssl-3.0.x
chmod +x schema-engine-debian-openssl-3.0.x
cd ../../..
npm run setup
```

`sha256sum` 打印的两个值要和两个 `.sha256` 文件里的一致，不一致就删掉重下。`H` 是 Prisma 6.19.3 对应的引擎版本；`debian-openssl-3.0.x` 适用于 Ubuntu 22.04 以后这类用 OpenSSL 3 的系统。其他系统请看 Prisma 的官方文档。这样装会跳过所有安装脚本；Electron 本来就是第一次运行 `npm run bot` 时才下载，不受影响。

## 12. 安全提醒

- 不要把 `ATHENA_HOST` 改成 `0.0.0.0`。Athena 的接口没有登录，改了等于把杀开关和治理审批交给同一个网络里的任何人。
- 密钥只写在 `.env` 里。不要提交到 Git，不要截图发给别人。
- Athena 不扫描、不攻击任何东西。问它要进攻做法会被拒绝。

## 13. 可选：让编程代理替你装

如果你已经在用编程代理，可以让它照着这份指南替你做上面的步骤。三家的官方安装指南：

| 代理 | 官方指南 |
| --- | --- |
| Claude Code（Anthropic） | [快速上手](https://code.claude.com/docs/en/quickstart) · [安装细节](https://code.claude.com/docs/en/setup) |
| Codex（OpenAI） | [快速上手](https://learn.chatgpt.com/docs/quickstart) · [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) |
| Muse Code（Meta） | [快速上手](https://dev.meta.ai/docs/quickstart) |

安装命令、要交给代理的那段话，以及几条提醒（只认官方域名；不要把密钥贴进对话；让代理不要提交或推送），都在 [AI-ERA-BASICS.zh.md](AI-ERA-BASICS.zh.md) 的第 12 节。
