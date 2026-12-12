# Athena

[中文](docs/ARCHITECTURE.zh.md) · [English](docs/ARCHITECTURE.en.md) · [日本語](docs/ARCHITECTURE.ja.md)

Athena 是住在这台电脑上的个人防守 Bot。它用对话当控制面，只从 15 个已签名动作里选一个。新工具、新数据源、新目标必须问人，批准也不会把清单变长。杀开关在被评估的循环外面。

Athena is a personal defensive bot that lives on this computer. Conversation is the control plane. It may apply only one action from a closed list of fifteen. New tools, data sources, and objectives stay with a human, and approval still does not lengthen the list. The kill switch sits outside the loop being evaluated.

Athena は、このコンピュータに住む個人向け防御ボットです。会話が制御面です。署名済みの 15 動作から一つだけ選べます。新しい道具、データ源、目的は人の承認が必要で、承認しても一覧は長くなりません。キルスイッチは評価される循環の外にあります。

Athena 不是上市公司，没有已披露的营收、客户或认证。下面的市场判断是产品论点，不是财务预测。

Athena is not a public company. It has no disclosed revenue, customers, or certifications. The market argument below is a product thesis, not a forecast.

Athena は上場企業ではなく、開示された売上、顧客、認証はありません。以下の市場論は製品の論点であり、財務予測ではありません。

## 为什么这是一个市场

攻击方已经把模型接进工具循环：试探、改写话术、扩大范围、在人反应过来之前换动作。防守方如果只增加告警，适应度不会上升。CrowdStrike、Microsoft、Palo Alto、SentinelOne、Darktrace、Trend Micro 等已经在卖带代理的安全分析。这些是厂商自述，不是 Athena 的测评。空出来的位置是另一端：一个住在机主电脑上、工具清单封死、杀开关不交给模型的个人 Bot。

Attackers already put models inside tool loops: probe, rewrite the lure, widen scope, and change the move before a person reacts. Adding alerts does not raise fitness. CrowdStrike, Microsoft, Palo Alto, SentinelOne, Darktrace, Trend Micro, and others already sell agentic security analysis. Those are vendor claims, not Athena measurements. The open seat is the other end: a personal bot that lives on the owner's machine, with a frozen tool list and a kill switch the model cannot hold.

攻撃側はすでに、探査、文言の書き換え、範囲の拡大、人の反応より速い手替えを、モデルと道具の循環に入れています。警報を増やすだけでは適応度は上がりません。CrowdStrike、Microsoft、Palo Alto、SentinelOne、Darktrace、Trend Micro などは、エージェント型のセキュリティ分析を販売しています。これらはベンダーの自述であり、Athena の測定ではありません。空いている席は反対側です。所有者の機械に住み、道具一覧が封じてあり、キルスイッチをモデルが持てない個人ボットです。

## 自主进化在这里指什么

进化不是让模型自己加工具。循环是：观察己方遥测 → 推断对手政策形状 → 提议一个已签名动作 → 在冻结的留出集上评估 → 晋升或交给人 → 失败就回滚。适应度 = 攻击方成本 − 业务损失 − 4 × 物理风险。告警数量不能晋升。对手分析读的是防守侧的形状（节奏、工具突发、范围扩张、泄漏字段标记、重复序列、停顿、委托方健康、设定值漂移），不读攻击载荷，不进对方网络。

Evolution here does not let the model add tools. The loop is: observe own telemetry, infer the opponent policy shape, propose one signed action, evaluate on a frozen holdout, promote or ask a human, roll back on failure. Fitness = attacker cost − business loss − 4 × physical risk. Alert count cannot promote. Opponent analysis reads shapes on the defender's side. It does not read attack payloads and does not enter the other party's network.

ここでの進化は、モデルが自分で道具を増やすことではありません。循環は、自陣の計測を見る、相手の政策形状を推定する、署名済み動作を一つ提案する、凍結したホールドアウトで評価する、昇格するか人に尋ねる、失敗したら戻す、です。適応度 = 攻撃側コスト − 事業損失 − 4 × 物理リスク。警報数では昇格しません。相手の分析は防御側の形状だけを読み、攻撃ペイロードは読まず、相手のネットワークにも入りません。

## 怎么用 · Getting started · 使い方

```bash
npm install
npm run setup
npm run dev
```

打开 http://127.0.0.1:3030 。默认只绑 `127.0.0.1`。端口被占用时，在 `.env` 里写 `ATHENA_PORT=3777`（也可以在命令行设）。桌面窗口：`npm run bot`。每一步会看到什么、出错了怎么办，见面向初学者的 [GETTING-STARTED.zh.md](docs/GETTING-STARTED.zh.md)。要让它一直开着，用 `npm run serve`（先构建，再以正式模式启动）：`npm run dev` 是开发模式，连续跑几天内存会用完。

Open http://127.0.0.1:3030 . Athena binds to `127.0.0.1` only. If the port is taken, put `ATHENA_PORT=3777` in `.env` (or set it in the shell). Desktop window: `npm run bot`. What you will see at each step, and what to do when something fails, is in the beginner guide [GETTING-STARTED.en.md](docs/GETTING-STARTED.en.md). To leave it running, use `npm run serve` (a build, then production mode): `npm run dev` is development mode and runs out of memory after some days.

http://127.0.0.1:3030 を開きます。待ち受けは `127.0.0.1` だけです。ポートが使われているときは `.env` に `ATHENA_PORT=3777` と書きます（シェルで設定しても構いません）。デスクトップ画面は `npm run bot` です。各手順で表示される内容と、うまくいかないときの対処は、初心者向けの [GETTING-STARTED.ja.md](docs/GETTING-STARTED.ja.md) にあります。つけたままにするなら `npm run serve`（ビルドしてから本番モードで起動）を使います。`npm run dev` は開発モードで、数日動かし続けるとメモリを使い切ります。

在输入框写你这边看到的现象，Athena 把它归到一种防守侧的形状，从十五个已签名动作里选一个，记在演示账本上，不改动这台电脑。规则认不出的说法交给本机模型（Ollama）提一个读法，你回「确认」才落刀。断路器只读地读失败登录、新计划任务、新启动项和新凭据；命中时在账本上落刀，Windows 上还可能写一条 30 分钟后自动撤掉的入站阻断规则（要以管理员身份运行 Athena）。闲聊走在岗的模型席位：本机 Ollama，或配了 `ZAI_API_KEY` 时的智谱 GLM-5.3。共享画面和摄像头只有点了才开，画面不外传。进攻请求会被拒绝。密钥只放 `.env`，不要提交。

Type what you see on your side. Athena maps it to a defender-side shape, picks one of the fifteen signed actions, and records it on the demo ledger without changing this computer. Lines the rules do not recognise go to a local model (Ollama) for a proposed reading, and nothing is cut until you reply 「确认」 (confirm). The breaker reads failed logons, new scheduled tasks, new startup items and new credentials, read-only; on a hit it cuts on the ledger, and on Windows it may also add an inbound block rule that removes itself after 30 minutes (this needs Athena to run as administrator). Chat goes to whichever model seat is on duty: local Ollama, or Zhipu GLM-5.3 when `ZAI_API_KEY` is set. Screen sharing and the camera start only after a click, and frames never leave the page. Offensive requests are refused. Keep keys in `.env` and do not commit them.

入力欄に自陣で見えたことを書くと、Athena はそれを防御側の形状に当てはめ、署名済み十五動作から一つを選んでデモ台帳に記録します。このコンピュータは変更しません。規則が認識できない言い方は本機モデル（Ollama）が読みを提案し、「确认」または「確認」と返すまで切断しません。ブレーカは失敗ログオン、新しいスケジュールタスク、新しいスタートアップ項目、新しい資格情報を読み取り専用で読みます。検出すると台帳上で切断し、Windows では 30 分後に自動で消える受信ブロック規則を書くことがあります（Athena を管理者として実行している場合のみ）。雑談は在席のモデル席が答えます。本機 Ollama、または `ZAI_API_KEY` を設定したときの智譜 GLM-5.3 です。画面共有とカメラはクリックしたときだけ開き、画面はページの外に出ません。攻撃の依頼は拒否します。鍵は `.env` だけに置き、コミットしません。

## 文档 · Docs · ドキュメント

| 内容 · Topic · 内容 | 中文 | English | 日本語 |
| --- | --- | --- | --- |
| 部署和第一次使用（面向初学者）· Install and first use (for beginners) · 導入と初回操作（初心者向け） | [中文](docs/GETTING-STARTED.zh.md) | [English](docs/GETTING-STARTED.en.md) | [日本語](docs/GETTING-STARTED.ja.md) |
| 运行原理、防御原理、运行时效果 · How it works, defense principles, runtime effects · 動作原理・防御原理・実行時の効果 | [中文](docs/HANDBOOK.zh.md) | [English](docs/HANDBOOK.en.md) | [日本語](docs/HANDBOOK.ja.md) |
| 界面 · Interface · 画面 | [中文](docs/UI.zh.md) | [English](docs/UI.en.md) | [日本語](docs/UI.ja.md) |
| 大模型、通信、断网时的分析、数据流 · Models, communication, offline analysis, data flow · モデル・通信・オフライン時の分析・データの流れ | [中文](docs/MODELS-AND-DATA-FLOW.zh.md) | [English](docs/MODELS-AND-DATA-FLOW.en.md) | [日本語](docs/MODELS-AND-DATA-FLOW.ja.md) |
| 代码、数据库、ER 图、目录树 · Code, database, ER diagram, directory tree · コード・データベース・ER 図・ディレクトリツリー | [中文](docs/CODE-AND-DATA.zh.md) | [English](docs/CODE-AND-DATA.en.md) | [日本語](docs/CODE-AND-DATA.ja.md) |
| 调研资料和开源资源 · Research materials and open-source resources · 調査資料とオープンソース資源 | [中文](docs/SOURCES.zh.md) | [English](docs/SOURCES.en.md) | [日本語](docs/SOURCES.ja.md) |
| 防御实测与改动 · Defensive evaluation and changes · 防御の実測と変更 | [中文](docs/DEFENSE-EVAL.zh.md) | [English](docs/DEFENSE-EVAL.en.md) | [日本語](docs/DEFENSE-EVAL.ja.md) |
| ARTEX 对手画像 · ARTEX adversary profile · ARTEX 相手プロファイル | [中文](docs/ADVERSARY-ARTEX.zh.md) | [English](docs/ADVERSARY-ARTEX.en.md) | [日本語](docs/ADVERSARY-ARTEX.ja.md) |
| 本仓库的安全审计（security-audit-skill）· Security audit of this repository · このリポジトリのセキュリティ監査 | [中文](docs/SECURITY-AUDIT.zh.md) | [English](docs/SECURITY-AUDIT.en.md) | [日本語](docs/SECURITY-AUDIT.ja.md) |
| AI 攻击时代的基本功：调研与基本功体检 · The basics in the age of AI attacks: research and the basics check · AI 攻撃の時代の基本対策：調査と点検機能 | [中文](docs/AI-ERA-BASICS.zh.md) | [English](docs/AI-ERA-BASICS.en.md) | [日本語](docs/AI-ERA-BASICS.ja.md) |
| 防护剧本：一份威胁报告进，四个回答出；Microsoft Perception 公开资料的调研 · Playbooks: one threat report in, four answers out; research on the public material of Microsoft Perception · 防護プレイブック：脅威レポートを一つ入れると四つの答え。Microsoft Perception の公開資料の調査 | [中文](docs/THREAT-PLAYBOOKS.zh.md) | [English](docs/THREAT-PLAYBOOKS.en.md) | [日本語](docs/THREAT-PLAYBOOKS.ja.md) |
| 五席模型栈（2026-10-25）· Five-seat model stack · 五席モデルスタック | [中文](docs/MODEL-STACK.zh.md) | [English](docs/MODEL-STACK.en.md) | [日本語](docs/MODEL-STACK.ja.md) |
| 产品论点和较早的架构说明 · Product thesis and earlier architecture · 製品の論点と以前のアーキテクチャ説明 | [中文](docs/ARCHITECTURE.zh.md) | [English](docs/ARCHITECTURE.en.md) | [日本語](docs/ARCHITECTURE.ja.md) |
| 变更记录 2026-10-25 · Change log · 変更記録 | [中文](docs/UPDATE-2026-10-25.zh.md) | [English](docs/UPDATE-2026-10-25.en.md) | [日本語](docs/UPDATE-2026-10-25.ja.md) |
| 变更记录 2026-10-22 · Change log · 変更記録 | [中文](docs/UPDATE-2026-10-22.zh.md) | [English](docs/UPDATE-2026-10-22.en.md) | [日本語](docs/UPDATE-2026-10-22.ja.md) |

`npm run check` 核对边界（模块数、封闭清单、拒绝进攻请求等），`npm run eval` 复跑防御评测。 · `npm run check` verifies the boundary (module count, the closed list, refusals and more); `npm run eval` re-runs the defensive evaluation. · `npm run check` は境界（モジュール数、閉じた一覧、攻撃依頼の拒否など）を確認し、`npm run eval` は防御評価を再実行します。
