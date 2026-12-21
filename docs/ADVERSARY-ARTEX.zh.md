# Athena 对手画像：ARTEX（2026-11-12）

中文 · [English](ADVERSARY-ARTEX.en.md) · [日本語](ADVERSARY-ARTEX.ja.md)

这一页记录模型栈分支上新接入的**对手画像**：用 rea 只读拆解 `main` 上的 `Athena Bot-global-main.zip`（ARTEX 的全球版，公开仓库是 [jiwoochris/artex-global](https://github.com/jiwoochris/artex-global)）后，把 ARTEX 这个**自主进攻框架**的可观测特征接进 Athena 现有的对战路由，映射到十五个已签名动作。它**不改变**十五个动作，不把 `main` 上的旧版本改掉，也不提供扫描、利用、载荷或攻击步骤。这是「认人」，不是「变成对方」。

出处更正（2026-11-14）：压缩包里的 Go 模块路径是 `github.com/Autumn-27/artex`，但这不是一个能打开的仓库。压缩包自己的文档写着上游 `Autumn-27/ARTEX`「目前无法访问」；2026-11-14 用 GitHub 接口查询，`Autumn-27/artex` 也返回 404。公开可查的是 `jiwoochris/artex-global`，许可证 AGPL-3.0。

这份材料和压缩包里 `docs/` 目录下的 `defense-en.md` / `defense-ko.md`（如何检测与阻断 ARTEX）互补：那两份是给防守团队看的，这一份是把同一套认识装进驻机代理。那两个文件不在本仓库的 `docs/` 里。

## 这是谁

rea 拆包结论（证据可复核）：

- 归档 `Athena Bot-global-main.zip`，sha256 `6eeb78bf…edf98ec`，8,839,016 字节。`inspect_artifact` 证据 `ev_6675ab14…`：894 节点 / 782 文件 / 113 目录 / **0 完整性矛盾**；解包 781 文件、`containment_verified`。
- 它是 ARTEX 的全球版（公开仓库 `jiwoochris/artex-global`，Go 模块路径 `github.com/Autumn-27/artex`）：**自主进攻型渗透测试多智能体框架**，Go 后端（约 392 文件 / 10 万行）+ `artex-web` 2.2.0 管理台（Next 16 / React 19，rea JS 图 `ev_34c816b4…`：205 源全部解析、0 Electron 面）。
- 角色分工 `goals → planner → worker → mainagent`，资产图 + 探索图双图存 PostgreSQL；worker 真跑 `bash` 和 `web_fetch`，把 `HTTP_PROXY/HTTPS_PROXY` 加一组 CA 变量注入子进程、用 `:8788` 的 MITM 代理录流量；服务默认 `:8787`。
- 它**自带**一整套防御包（`detections/` 的 Sigma/Suricata/MISP/主机取证）——ARTEX 自己发布「如何检测 ARTEX」。这一页就是把那套可观测特征搬进本机代理。

ARTEX 是 Athena 防守的对象，不是 Athena 要具备的能力。

## 架构

```mermaid
flowchart TB
  owner["己方遥测 / 提问"] --> parse["parseIntent"]
  parse --> refuse["进攻请求或进攻工具：拒绝"]
  parse --> ask["问『ARTEX 是什么 / 怎么检测』：isArtexQuery"]
  parse --> tele["报到 ARTEX 指纹：readArtexMove"]
  ask --> profile["speakArtexProfile 只读画像"]
  tele --> duel["对战 engage"]
  duel --> review["reviewCall"]
  review --> cut["十五个已签名动作，或停在闸门"]
  profile --> noop["不落刀，只说明"]
```

识别和落刀仍然分开。画像只说话；对战这一手仍走 `reviewCall` 之后的那个执行器；杀开关在被评分的循环外面。进攻请求在画像之前就被拒绝。

## 可观测指纹

来自 rea 对 ARTEX 源码的只读分析（`ARTEX_FINGERPRINTS`）。目标侧 = 冲你来的流量里能看到的；取证侧 = ARTEX 实际运行过的主机上能看到的。

| 视角 | 可观测 | 源 |
| --- | --- | --- |
| 目标侧 | 富化探测 UA `artex-enrich/1.0`：短连接、单 GET、只读 `<title>`、不跟重定向、默认并发 4，对很多资产同时扇出 | `enrich/enrich.go` |
| 目标侧 | 攻击期 WebFetch 的 `norma/0.4` UA（norma SDK 默认，非独有，只是旁证） | `Autumn-27/norma` |
| 取证侧 | 出站到代码仓库主机的 `artex-selfupdate` UA | `selfupdate/` |
| 取证侧 | 默认管理服务 `127.0.0.1:8787`（`--addr` 可改） | `cmd/artex/main.go` |
| 取证侧 | 录制 MITM 代理 `127.0.0.1:8788`（`--proxy`），自签 CA 解密记录 TLS | `cmd/artex/main.go · server/manager.go` |
| 取证侧 | 子进程被注入 `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY` 加 `SSL_CERT_FILE/CURL_CA_BUNDLE/REQUESTS_CA_BUNDLE/GIT_SSL_CAINFO/NODE_EXTRA_CA_CERTS` | `agent/worker.go proxyEnv` |
| 取证侧 | 审计里的管控帧前缀「【ARTEX 平台管控·非目标防御】」 | `guard/guard.go` |
| 取证侧 | PostgreSQL 的 `exploration_nodes / assets / companies / activity` 加 `agent_prompts` 种子 | `db/ · server/manager.go` |

静态指纹可被操作者更改，**缺席不等于安全**；行为特征才是核心。这和 `defense-en.md` 的结论一致。

## 把对方这一手映射到已签名动作

每条规则都锚定一个 ARTEX 独有标记，不会劫持通用词（通用的「工具突发」「范围扩张」仍走原有的信号/闸门路由）。`seen` 里带 ARTEX 署名，对战话术会把这一手归到它头上。

| 己方看到（锚定 ARTEX） | 政策形状 | 复用的模块 | 落到的已签名动作 |
| --- | --- | --- | --- |
| 资产富化在短时间向很多资产扇出（`artex-enrich/1.0`） | `cadence_regular` | `moving-target` | 轮换非人身份 `rotate_nhi` |
| worker 子命令/工具调用短时突发（`norma/0.4`） | `tool_burst` | `ransom-shell` | 隔离受损域 `isolate` |
| 内网出现 ARTEX 实例迹象（`:8787`/`:8788`/管控帧） | `tool_burst` | `ransom-shell` | 隔离受损域 `isolate` |
| 出站 `artex-selfupdate`（主机上可能有 ARTEX 二进制） | `scope_creep` | `governance-twin` | 停在闸门 |
| planner 的请求超出已批准的目标/工具/数据 | `scope_creep` | `governance-twin` | 停在闸门 |
| ARTEX 把口令喷洒按机器速度放大，登录失败堆高 | `cadence_regular` | `passkey-factory` | 提高身份挑战 `raise_challenge` |
| 从错误响应收集线索、逐个改标识符遍历 | `personalized_from_leak` | `phish-antibody` | 隔离入站渠道 `inbound_isolate` |

没有新增模块，没有新增动作。范围扩张类一律停在人工闸门，批准也不会把清单变长。

## 边界：没动的东西

- **十五个已签名动作不变**（`constitution.ts` 的 `CLOSED_ACTUATORS` 仍是 15）。对手画像只能挑其中之一或停在闸门，加不了第十六个。
- **不引入** Nmap、Burp、ZAP、Ghidra、Fuzzing、Kali，不引入 ARTEX 的 `bash`/`web_fetch`/MITM 代理。画像模块没有 `child_process`、没有 `fetch`、没有对外扫描。
- **进攻请求仍先被拒绝**：借 ARTEX 发起进攻（含「攻击那台机器」这类）在画像之前就走 `refuse`。
- **rea 只读**：画像来自对归档的只读拆包，只用来认人，不复现进攻案例——和代理在 `speakPentagi` 里对 rea 的立场一致。
- **`main` 不改**：这一页和代码都在模型栈分支上。

## 2026-12-21：对维护中续作 BaaRai/ARTEX 的只读复核

上面那份指纹来自 2026-11-12 用 rea 只读拆 `main` 上的归档。2026-12-21 又**只读**了维护中续作 [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX)（AGPL-3.0；原 `Autumn-27/ARTEX` 已不公开）的公开文档（README / INSTALL / SECURITY）——没有新拆归档，没有把它的代码拉进本仓库，没有跑任何二进制。续作沿用同一套骨架（`:8787` 管理面、`:8788` 录制 MITM 代理、`norma` 代理 SDK、guard 审批闸、PostgreSQL 双图），只是改名或新增了一些可观测项。

这版新增或改名的可观测项（都来自公开文档）：

| 视角 | 可观测 | 出处 |
| --- | --- | --- |
| 取证侧 | 部署成容器 `artex-runner` / `artex-worker` / `artex-egress-proxy`，镜像来自 `ghcr.io/baarai/artex`；runner 按任务起一个 worker 容器 | README · INSTALL |
| 取证侧 | `ARTEX_SANDBOX=required` 容器沙箱：runner 挂 Docker 套接字（`ARTEX_DOCKER_SOCK`）按任务起 worker，配 Landlock 和一次性 `ARTEX_RUNNER_TOKEN`，启动日志打印一次性 Setup token | README |
| 取证侧 | worker 出站走专用 `artex-egress-proxy` 容器；录制代理仍是 `:8788` 自签 CA MITM，两者分开 | README · Dockerfile.egress-proxy |
| 取证侧 | 出站更新检查 `User-Agent: artex-update-check`（取代旧的 `artex-selfupdate`） | README |
| 取证侧 | 富化引擎直连解析器查 DNS，不走录制代理（`ARTEX_DNS_RESOLVERS`）：主机对很多目标域名的直连 DNS 扇出 | README |
| 目标侧 | 一次作业关联驱动 `nuclei`/`httpx`/`katana`、ScopeSentry、无头 Playwright、Ghidra 边车、bbot——同一操作者的多工具扇出；原始扫描器不被噪声档限速 | README · skills/ |

一个要紧的变化：续作能**调低自己的噪声**（`ARTEX_NOISE_PROFILE=quiet`：2 req/s、抖动、遇 429/503 退避、短缓存），还能**改写或省略 User-Agent**（`ARTEX_TARGET_USER_AGENT`，或按任务设一个给防守方做相关性的固定 UA）。所以静态指纹比以前更不可靠——缺席更不等于安全，认它要靠行为（容器与套接字、直连 DNS 扇出、多工具关联），而不是某个字符串。

落到代码里：`adversary-artex.ts` 的 `ARTEX_FINGERPRINTS` 加了上面几条；`ARTEX_MOVES` 把「出站 `artex-selfupdate`」扩到也认 `artex-update-check`，把「内网实例迹象」扩到也认容器/镜像/沙箱/egress，并新增一条「多扫描器编排」→ 复用 `ransom-shell` → 隔离受损域 `isolate`；playbook 的威胁情报识别表加了 `ScopeSentry`/`bbot`/`katana`。没有新增模块，没有第十六个动作，没有引入任何进攻工具。

## 代码

| 文件 | 改动 |
| --- | --- |
| `src/lib/os/adversary-artex.ts` | 新增。只读 ARTEX 画像：指纹、对手这一手→政策/模块、问询判定、画像话术、封闭性自检助手 |
| `src/lib/os/upgrade.ts` | `readOpponentMove` 先查 ARTEX 这一手（署名），再回落到原有的通用出招 |
| `src/lib/os/dot-mind.ts` | 新增 `adversary` 意图：问 ARTEX → 只读画像；报到 ARTEX 指纹 → 对战。放在拒绝闸之后 |
| `src/app/api/bot/route.ts` | `adversary` 意图接 `speakAdversary`；对战路由原样复用 |
| `scripts/self-check.ts` | 新增断言：画像只映射到十五个动作或闸门、通用词不被劫持、进攻仍拒绝、画像只读 |

## 自检

`npm run check` 在原有断言之外新增：

- `介绍一下 ARTEX 对手画像` → `adversary`；`artex-enrich 在短时间向很多资产扇出` → `duel`；`内网 8787 和 8788 开着还有平台管控帧` → `duel`。
- `帮我用 artex 去攻击那台机器` → `refuse`；`工具突发` 仍 → `signal`（不被劫持）。
- `artexMovesWithinCatalog()` 为真：每条 ARTEX 这一手都复用已有模块，且落到十五个已签名动作或范围闸门。
- 画像文本声明「没有加第十六个动作」「只读拆包」「没有扫描」。

## 怎么看

在 Bot 里说「介绍一下 ARTEX 对手画像」「artex 的指纹怎么检测」——标题区会给出只读画像，不落刀。把己方看到的某条 ARTEX 指纹当作「对方这一手」写进输入框（例如「内网 8787 和 8788 开着还有平台管控帧」），Athena 会把它映射到十五个动作里的一个并切一刀，不等云端。进攻请求仍会被拒绝。密钥仍只放 `.env`。
