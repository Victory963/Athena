# Athena のコードとデータベース（2026-11-14）

[中文](CODE-AND-DATA.zh.md) · [English](CODE-AND-DATA.en.md) · 日本語

このページは、コードを読む人、コードを変える人のためのものです。使っている技術、ファイルの並べ方、各ファイルの担当、一回のリクエストが通る関数、データベースの中身、API と設定を説明します。動作の仕組みは [HANDBOOK.ja.md](HANDBOOK.ja.md) を見てください。

## 1. 技術スタック

| 部分 | 使っているもの | 何をするか |
| --- | --- | --- |
| 画面とサービス | Next.js 15（App Router）、React 19、TypeScript | 一つのプロセスがページと API の両方を提供する |
| データベース | Prisma 6 + SQLite | 本機のファイル `prisma/dev.db` 一つ。データベースサーバはない |
| デスクトップシェル | Electron 44 | 任意。会話画面を一つのウィンドウに入れる |
| スタイル | 会話画面は `dot-css.ts` にインラインで書いた CSS。コンソールは Tailwind 3 | — |
| インジェクション分類器 | `@huggingface/transformers` と `onnxruntime-node` | CPU 上でテキスト分類モデルを一つ動かす |
| スクリプト | `tsx` | TypeScript で書いた自己検査と評価を直接実行する |
| 大規模モデル | 本機の Ollama、または鍵を設定したホスト型 API | 任意。入れなくても動く |

コードは約 11,000 行（文書を除く）で、そのうち TypeScript が約 10,100 行です。評価の文もこれに含まれます。

## 2. ディレクトリツリー

```text
Athena/
├── README.md
├── package.json                  スクリプトと依存関係
├── package-lock.json             固定した依存関係のバージョン
├── .env.example                  設定の見本。.env にコピーして使う
├── next.config.ts                Next.js の設定
├── tsconfig.json                 TypeScript の設定。@/ は src/ を指す
├── tailwind.config.ts            コンソール用の Tailwind 設定
├── postcss.config.js
├── docs/                         文書。中国語、英語、日本語
├── vendor/security-audit-skill/   Cloudflare のセキュリティ監査スキル。無改変、sha256 の一覧付き
├── electron/
│   ├── main.cjs                  デスクトップのウィンドウ: ポートにいるのが Athena か確かめてからウィンドウを開く
│   ├── preload.cjs               公開するのは三つのメソッドだけ: しまう、画面の一覧、画面の選択
│   └── launch-config.cjs         待ち受けアドレスとポートの唯一の出どころ（コマンドラインが優先、次に .env）
├── prisma/
│   ├── schema.prisma             十二のテーブルの定義
│   ├── seed.ts                   デモデータを入れる
│   └── migrations/               テーブルを作る SQL
├── scripts/
│   ├── setup.cjs                 npm run setup: .env を作り、データベースを作り、デモデータを入れる
│   ├── serve.cjs                 npm run dev / start: ループバック Host ガードの後ろで Next を起動する
│   ├── self-check.ts             npm run check: 自己検査
│   ├── self-check-audit.ts       自己検査のうちセキュリティ監査の部分
│   ├── security-audit.ts         npm run audit:security: このリポジトリのセキュリティ監査
│   ├── basics.ts                 npm run basics: 基本対策の点検、台帳のバックアップ、見張り用ファイル
│   ├── rate-limit.cjs            前段サーバーが使う回数制限
│   ├── door-watch.cjs            前段サーバーの戸口：おとりのアドレス、遅い応答、偽の資格情報、一日ごとの記録
│   ├── self-check-basics.ts      自己検査のうち基本対策の点検の部分
│   ├── playbook.ts               npm run playbook：防護プレイブック
│   ├── self-check-playbook.ts    自己検査のうち防護プレイブックと戸口の部分
│   ├── basics-eval.ts            npm run eval:basics：点検の頼み方と報告の振り分けの確認
│   ├── basics-eval-set.ts        見ずに書かれ、凍結した取り置きの試験セット。4 セット
│   ├── defense-eval.ts           npm run eval: 防御評価
│   ├── defense-eval-set.ts       評価に使う文
│   ├── warm-guard.ts             インジェクション分類器を手動で一回、強制的に較正する
│   └── install-glm-5.2.py        GLM-5.2 のウェイトを手動でダウンロードする（約 217 GB。Athena が自分で実行することはない）
└── src/
    ├── middleware.ts             どのリクエストもまずここを通る: リクエストガード
    ├── app/
    │   ├── page.tsx              トップページ: 会話画面
    │   ├── layout.tsx            サイト全体の外枠
    │   ├── globals.css
    │   ├── actions.ts            コンソールのボタンの裏にある server action
    │   ├── (console)/            コンソールのページ
    │   │   ├── layout.tsx        左の列、上部バー、キルスイッチのボタン
    │   │   ├── os/               制御面
    │   │   ├── modules/[slug]/   モジュール一つ
    │   │   ├── audit/            監査台帳
    │   │   ├── security-audit/   セキュリティ監査の結果（読み取り専用）
    │   │   ├── basics/           基本対策の点検の結果（読み取り専用）
    │   │   ├── playbooks/        防護プレイブック：開始、四列の一覧、レポート、これまでのセッション
    │   │   ├── overview/  architecture/  swot/  roadmap/
    │   ├── lp/[lang]/            三つの言語の紹介ページ
    │   └── api/
    │       ├── bot/route.ts      会話の入口。いちばん大事なファイル
    │       ├── status/           読み取り専用: システムの状態
    │       ├── audit/export/     読み取り専用: 監査の書き出し
    │       ├── kill/             キルスイッチを押す、または離す
    │       ├── kill/on/          キルスイッチを押すことだけができる。回数の制限なし
    │       ├── playbook/         防護プレイブック：一覧、一回のセッション、一回の開始
    │       ├── governance/       ガバナンス提案を承認または却下する
    │       ├── modules/[slug]/run/  モジュールを一つ走らせる
    │       ├── signals/          デモの形状を一つ分類するだけ
    │       └── tick/             ティックを一つ進める
    ├── components/
    │   ├── bot/
    │   │   ├── AthenaDot.tsx     会話画面のすべての操作
    │   │   ├── dot-css.ts        会話画面のスタイル
    │   │   └── frame-look.ts     画面を本機で大まかに判定する
    │   ├── Pipeline.tsx          モジュールページの五段階のパイプライン
    │   ├── DomainPanel.tsx       モジュールページのデモ領域の状態
    │   ├── SignalLab.tsx         アーキテクチャページの三つの形状ボタン
    │   └── Ticker.tsx            連続ティックのボタン
    └── lib/
        ├── prisma.ts             Prisma クライアントのシングルトン
        ├── seed.ts               リクエストが来たとき、デモデータが入っていることを確かめる
        ├── lp.ts                 紹介ページの三言語の文面
        └── os/                   防御ロジック。次の節を参照
```

リポジトリに入れない本機のファイル: `.env`、`prisma/dev.db`、`.cache/`、`node_modules/`、`.next/`。

## 3. コード地図: `src/lib/os/`

防御ロジックはすべてこのディレクトリにあります。

| ファイル | 行数 | 役割 | 主なエクスポート |
| --- | --- | --- | --- |
| `constitution.ts` | 306 | 憲法: 十五の動作、二十の禁止項目、動作の効果、適応度、政策形状、六層の法 | `CLOSED_ACTUATORS`、`FORBIDDEN`、`EFFECTS`、`fitnessOf`、`inferPolicy`、`reviewCall`、`planMtd` |
| `catalog.ts` | 505 | 二十二のモジュールと七つのデモテナントの定義 | `MODULES`、`TENANTS`、`moduleBySlug` |
| `engine.ts` | 751 | 実行エンジン: 観察、推論、提案、評価、昇格またはゲート、ロールバック、ティック、キルスイッチ、ガバナンス | `executeLoop`、`tickSim`、`decide`、`evaluateDecision`、`rollbackModule`、`resolveGate`、`setKill`、`decideGovernance` |
| `dot-mind.ts` | 801 | 一文がどの意図に当たるか。拒否ゲート。すべての定型文 | `parseIntent`、`isOffenseRequest`、`asksToSeeHost`、`speak…` |
| `triage.ts` | 777 | 計測のトリアージ: 二つの手がかりの規則、質問の判定、定例の判定、モデルの読みの検証 | `matchSymptom`、`isQuestionOnly`、`readsAsRoutine`、`worthAsking`、`readSuggestion`、`sharedRun`、`TRIAGE_SYSTEM` |
| `adversary-artex.ts` | 208 | ARTEX の相手プロファイル: 読み取り専用のフィンガープリントと、それに対応する一手 | `readArtexMove`、`isArtexQuery`、`speakArtexProfile` |
| `upgrade.ts` | 142 | 一文を一手に変える。ソフトウェアの信頼の基点。パッチのゲート。合成の自己対戦 | `readOpponentMove`、`attest`、`selfPlay`、`upgradeBoard` |
| `model-stack.ts` | 343 | 五席のモデルスタック: 誰が在席しているか、どの席を選ぶか、どう聞くか | `stackBoard`、`askDefender`、`askLocalSeat`、`askLocalSeatDetailed`、`chooseLightModel`、`pickLane`、`isUncensored`、`isOffenseTool` |
| `glm-resident.ts` | 233 | 智譜 GLM の経路。本機 GLM サービスの身元確認。GLM-5.2 のウェイトの登録 | `askGlm`、`glmStatus`、`localGlmReady` |
| `prompt-rules.ts` | 197 | 会話のプロンプトにある二種類の質問と、必ず守る規則。返答全体の検証と、一文ごとの検証 | `CHAT_KINDS`、`SEAT_RULES`、`vetReply`、`groundReply`、`unsupportedClaim` |
| `local-breaker.ts` | 767 | 本機ブレーカ: Windows と Linux の計測値、判定、基線、ファイアウォール規則 | `readLocalBreaker`、`decideBreaker`、`noteBaseline`、`holdOutbound`、`blockPublicSource`、`parseAuthLines` |
| `host-sense.ts` | 205 | ホストの検知: プロセス数、待ち受けポート、メモリ、ディスク | `senseHost`、`hostPolicyHint`、`parseSsListeners` |
| `guard-roster.ts` | 130 | インジェクション・ガードの閉じた名簿、本機の語彙表、凍結したホールドアウト、在席の記録 | `lexiconLabel`、`GUARD_HOLDOUT`、`admitRepo`、`readPin` |
| `guard-rank.ts` | 191 | 分類器の読み込み、ホールドアウトによる順位付け、Hub 上の新しい分類器を提案にすること | `activeGuardLabel`、`rankGuards` |
| `request-guard.ts` | 70 | 自分の API のガード判定。純粋関数 | `guardRequest` |
| `owner-audit.ts` | 73 | Semgrep でこのリポジトリを読み取り専用で監査する | `auditOwnerRepo` |
| `security-audit/skill.ts` | 146 | 同梱のセキュリティ監査スキルを照合する。原文のブロックを取り出す。スキルの二つの検証器を動かす | `verifySkill`、`blockText`、`runValidator` |
| `security-audit/recon.ts` | 260 | セキュリティ監査の読み取り専用の偵察。入口、危険な行き先、コミット | `reconRepo`、`scanSource`、`architectureSummary` |
| `security-audit/ledger.ts` | 228 | カバレッジ台帳。単位、ID の符号化、優先順位、延期 | `seedUnits`、`coverageId`、`huntingOrder`、`defer` |
| `security-audit/hunt.ts` | 458 | 本機のモデルによる探索、「カバー済み」の再確認、独立した検証、引用の照合 | `huntUnit`、`groundRecord`、`readHunterResult`、`readCoverCheck` |
| `security-audit/run.ts` | 451 | 回のフォルダ、二つの構造化ファイル、報告、取り込み | `createRun`、`finalizeRun`、`importRun`、`latestRun` |
| `security-audit/index.ts` | 358 | 回の開始と終了、中断した回の後始末、台帳への反映、話し方 | `beginAudit`、`closeStale`、`applyRun`、`speakAuditStatus` |
| `basics/index.ts` | 377 | 基本対策の点検：10 項目をまとめ、「先にこの数件」を並べ、台帳に書き、返答を作る | `runBasics`、`speakBasics`、`latestStored`、`parseFront` |
| `basics/exposure.ts` | 374 | このコンピュータ自身の待ち受けポート：読み取り、分類、「影響 × 届きやすさ」での順位づけ | `readExposure`、`rankExposure`、`parseSsProcesses`、`parseWindowsListeners` |
| `basics/patch.ts` | 295 | パッチの計測と評価。更新がいつから待っているかを覚える | `readPatch`、`gradePatch`、`notePending` |
| `basics/backup.ts` | 395 | 台帳のスナップショット、sha256 の一覧、任意の暗号化、復元の演習、バックアップの状況 | `createBackup`、`verifyBackup`、`backupPosture` |
| `basics/canary.ts` | 488 | 見張り用ファイルとその一覧：設置、確認、置き直し、ファイルごとの作動の判定 | `plantCanaries`、`checkCanaries`、`canaryDecision` |
| `basics/credentials.ts` | 469 | `.env`、ビルド成果物、ソースの認証情報の確認。名前と位置だけを伝える | `readCredentials`、`scanSourceSecrets`、`findBundleLeaks` |
| `basics/coverage.ts` | 112 | 見張りの時間単位の記録 | `noteBeat`、`readCoverage` |
| `basics/retention.ts` | 80 | 保存期限の計測。明示的な片付け | `readRetention`、`pruneExpired` |
| `basics/metrics.ts` | 73 | 防御の質の 3 つの数字 | `readMetrics`、`speakMetrics` |
| `basics/remote-login.ts` | 349 | SSH とリモートデスクトップの設定の計測 | `readRemoteLogin`、`parseSshd` |
| `basics/notices.ts` | 251 | 見張りが見つけたこと：事実だけを記録し、文はコードが組み立て、名前は設定か台帳が知っているときだけ口にする | `queueNotice`、`takeNotices`、`speakNotice` |
| `basics/atomic.ts` | 21 | 状態ファイルの不可分な書き込み：一時ファイルに書いてから名前を変える | `writeAtomic` |
| `playbook/index.ts` | 283 | 防護プレイブック：六つの定義、工程を順に動かす、セッションと保留中の提案を書く | `PLAYBOOKS`、`runPlaybook`、`speakGlance`、`listSessions`、`loadSession` |
| `playbook/attack.ts` | 158 | ATT&CK の技術 66 個（番号、名称、戦術は MITRE のデータから）、それぞれが対応する「守る側にあるもの」と、見つける手がかり | `TECHNIQUES`、`techniqueById`、`SURFACE_LABEL` |
| `playbook/threat-intel.ts` | 419 | 第一工程：文章から行為者、ツール、指標、技術を読み取る。レポートの値はクリックできない形で書く | `extractThreatIntel`、`reportThreatIntel`、`refang` |
| `playbook/recon.ts` | 352 | 第二工程：このコンピュータの構成だけから、対照表、候補、乗っ取られたと仮定した経路 | `readHostFacts`、`assessExposure`、`reportRecon` |
| `playbook/detect.ts` | 818 | 第三工程：すでに見ているもの、九本の下書きと Sigma ルール、ログの解析、再生、評価 | `authorDetections`、`readHistory`、`sprayThenSuccess`、`parseAuthEvents`、`parseAccessLog` |
| `playbook/posture.ts` | 179 | 第四工程：点数、順番、結論、読めなかったものの一覧 | `prioritise`、`scoreOf`、`verdictOf` |
| `playbook/investigate.ts` | 174 | もう一つの工程：見張りの発見一件を前後の文脈に戻す。読むのは Athena 自身の監査台帳だけ | `readFindings`、`parseFindingRow`、`investigate`、`reportInvestigation` |
| `playbook/door.ts` | 125 | 戸口の記録を見張りの発見として読み、既存のモジュールに落とす | `readDoorSigns`、`decideDoor`、`doorAnswers` |
| `signals.ts` | 62 | 三つのデモ形状の分類 | `classifySignal` |
| `seed-all.ts` | 112 | デモデータを入れる。入れるのは一度だけ | `seedAll` |
| `dot-ideas.ts` | 181 | 「第一性原理」（第一原理）と「创意」（アイデア）の二つの定型文の中身 | `PRINCIPLES`、`DOT_IDEAS` |
| `market.ts` | 134 | SWOT と紹介ページが引用するベンダーへのリンク | `VENDORS` |

依存の向きは一方向です。`constitution` はほかのどのファイルにも依存しません。`catalog` はそれだけに依存します。`triage`、`adversary-artex` はその上、`dot-mind` と `engine` はさらに上にあります。`route.ts` がそれらをつなぎ合わせます。

## 4. 一回のリクエストが通る関数

**規則が認識できる計測を一つ報告する**:

```text
POST /api/bot
  middleware → guardRequest                       本機自身のページかどうか
  route.POST → parseIntent                        dot-mind.ts
      isOffenseRequest                            拒否ゲート
      readOpponentMove                            upgrade.ts
          readArtexMove / matchSymptom            adversary-artex.ts / triage.ts
  engage(move)                                    route.ts
      releaseBusinessBudget                       事業予算が上限に達していたら一段戻す
      reviewCall(actuator)                        constitution.ts
      prisma.sensorReading.create                 自陣の計測値を一件記録する
      executeLoop                                 engine.ts
          inferPolicy → decide → evaluateDecision
          applyDomain → antibody / systemState / moduleState
  prisma.auditEvent.create                        この一文を記録する
```

**規則が認識できない陳述を一つ報告する**:

```text
route.POST → parseIntent が talk を返す
  activeGuardLabel                                インジェクション判定
  matchSymptom                                    規則に当たったが定例作業らしい → 尋ねる
  worthAsking → askLocalSeatDetailed(TRIAGE_SYSTEM)  本機の席だけに聞く。最大 35 秒待つ
  readSuggestion                                  ラベルは一覧の中、根拠は元の発言
  pendingMove = …；speakSuggestion                 「确认」（確認）を待つ
  時間切れ（モデルがまだ読み込み中） → speakSeatWaking  ありのままに言い、雑談として扱わない
次の一文「确认」（確認） → engage(pendingMove.move)
```

**雑談**: `readingsDigest` → `askDefender` → `vetReply` → `groundReply`（作り出された具体的な事実を一文ずつ削除する）→ 表示する。または `groundedStatus`、`speakUnsupported` に置き換える。「你刚才做了什么」（さっき何をしたの）と尋ねられたときは `recentActions` に切り替え、監査台帳を直接読む。

**ブレーカのポーリング**（ページから 20 秒ごとに一回）:

```text
POST /api/bot {watch: true}
  readLocalBreaker → noteBaseline → expireBreakerRules
  decideBreaker                                   四種類の信号から一つを取る
  claimBreaker                                    同じ事象は沈黙期間内に繰り返さない
  rememberBreaker → holdOutbound(10 分) → blockPublicSource
  engage(…, 予算は戻さない)
```

**一回のティック**: `tickSim` → 合成の計測値を一件書く → 順番が来たモジュールが `executeLoop` → 四ティックごとにガバナンス提案を一件足す。

## 5. データベース

SQLite で、ファイルは一つ、テーブルは十二です。定義は `prisma/schema.prisma` にあります。

```mermaid
erDiagram
  Tenant ||--o{ ModuleState : "tenantId"
  Tenant ||--o{ SensorReading : "tenantId"
  ModuleState ||..o{ Antibody : "moduleSlug、外部キーなし"
  ModuleState ||..o{ HoldoutCase : "moduleSlug、外部キーなし"
  ModuleState ||..o{ AuditEvent : "moduleSlug、外部キーなし"
  PlaybookSession ||--o{ PlaybookStep : "sessionId"

  SystemState {
    int id PK "常に 1"
    boolean killSwitch
    float fitness
    float attackerCost
    float businessLoss
    float physicalRisk
    float businessBudget
    float physicalBudget
    float falsePositiveBudget
    int tick
    int catalogSize "常に 15"
    datetime updatedAt
  }
  Tenant {
    string id PK
    string name
    string kind
    string narrative
  }
  ModuleState {
    string id PK "モジュールの slug"
    string name
    string domain
    string osRole "kernel または product"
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
    boolean merged "常に false"
    datetime createdAt
  }
  PostureCheck {
    string id PK
    datetime at
    string runId "同じ回の 10 行で共通"
    string item "exposure、patch、backup など 10 種"
    string status "ok、attention、action、unknown"
    int score
    string summary
    string detail "JSON：数と名前"
  }
  BackupRecord {
    string id PK
    datetime at
    string fileName
    string location "バックアップのフォルダ"
    string deviceId
    boolean sameDevice "台帳と同じディスクかどうか"
    int bytes
    string sha256
    int rows
    datetime verifiedAt "空の場合あり"
    boolean verifyOk "空の場合あり"
  }
  PlaybookSession {
    string id PK
    datetime startedAt
    datetime finishedAt "空でもよい"
    string playbook "五つのプレイブック名のどれか"
    string title
    string inputSha "レポート全文の sha256"
    int inputChars
    string excerpt "冒頭の 300 文字、無害化したもの"
    string status "in_progress、completed、ended_with_failures"
    string verdict "空でもよい"
    string glance "JSON：工程ごとの数行の一覧"
  }
  PlaybookStep {
    string id PK
    string sessionId FK
    int ordinal
    string station "四つの工程名のどれか"
    string status "in_progress、completed、failed"
    string output "JSON：その工程の構造化された出力"
    string report "Markdown"
  }
```

本当の外部キーは三本だけです。`ModuleState.tenantId` と `SensorReading.tenantId` が `Tenant` を指し、`PlaybookStep.sessionId` が `PlaybookSession` を指します。抗体、ホールドアウト、監査は `moduleSlug` という文字列でモジュールに対応づけていて、データベースはそれを強制しません。`SystemState` と `GovernanceProposal` は独立したテーブルです。

| テーブル | 何を保存するか | 初期の行数 | 誰が書くか |
| --- | --- | --- | --- |
| `SystemState` | 全体の状態: キルスイッチ、適応度の三つの成分、三つの予算、ティック、一覧の長さ | 1 | エンジンが昇格のときに適応度を変える。ティックが `tick` を変える。`setKill` がキルスイッチを変える |
| `Tenant` | 七つのデモテナント | 7 | デモデータを入れるときだけ書く |
| `ModuleState` | 二十二のモジュールそれぞれの状態、直近一巡の五段階の記録、デモ領域の状態とその一つ前の版 | 22 | エンジンが一巡するたびに書く。ロールバックと人のゲートも書く |
| `SensorReading` | 自陣の計測値。`metrics` は九つの数: 間隔の分散、一時間あたりのアカウント数、漏洩フィールドのヒット、反復度、休止の分数、委託先の健全性、設定値のずれ、一分あたりのツール呼び出し、範囲拡大の回数 | 7 | ティックごとに一件。会話で一回切断するたびに一件 |
| `HoldoutCase` | 凍結したホールドアウト。モジュールごとに二件 | 44 | デモデータを入れるときだけ書く |
| `Antibody` | 昇格した動作。モジュールごとに版が一列に並び、有効なのは一つの版だけ | 0 | エンジンが昇格のときに書く。ロールバックのときに無効にする |
| `AuditEvent` | 監査台帳 | 1 | すべての経路が書く |
| `GovernanceProposal` | ガバナンス提案。`merged` が真になることは決してない | 2 | デモデータを入れるとき、範囲拡大のとき、四ティックごと、新しい分類器を見つけたときに書く。人が承認または却下したときに `status` を変える |
| `PostureCheck` | 基本対策の点検の結果。1 項目につき 1 行で、同じ回の行は `runId` が共通。`detail` は数と名前だけ | 0 | 点検のたびに 10 行。`npm run basics -- prune --yes` で期限切れを削除 |
| `BackupRecord` | 台帳のスナップショットごとの記録：ファイル名、sha256、行数、台帳と同じディスクかどうか、復元の演習の結果 | 0 | `npm run basics -- backup` が書く。演習のあと `verifiedAt` と `verifyOk` を更新 |
| `PlaybookSession` | 防護プレイブックのセッション一回：どのプレイブックか、レポートの名前と sha256（全文は保存しない）、状態、結論、工程ごとの数行の一覧 | 0 | セッションごとに一行。終わったときに状態を更新 |
| `PlaybookStep` | セッションの工程一つ：構造化された出力（JSON）と、人が読むレポート（Markdown） | 0 | 工程の開始時に書き、終了時に更新。セッションと一緒に消える |

監査によく出てくる `action`:

| `actor` | `action` | いつ |
| --- | --- | --- |
| `athena-dot` | `utterance` | あなたが、雑談でも拒否されるものでもない一文を言った |
| `athena-dot` または `ticker` | `observe`、`infer` | エンジンが計測値を読み、政策形状を推論した |
| `engine` | `propose`、`eval`、`promote`、`gated`、`rejected`、`governance` | エンジンの後半の段階 |
| `athena-dot` | `suggest` | 本機のモデルが読みを一つ提案した |
| `human` | `confirm` | あなたが読みを一つ確認した |
| `athena-dot` | `local_breaker` | ブレーカが当たった |
| `athena-dot` | `host_sense`、`host_denied` | 本機を見た、または見ることを許されなかった |
| `athena-dot` | `rank` | インジェクション・ガードの較正 |
| `athena-dot` | `basics_check`、`security_audit` | 基本対策の点検を一回行った。セキュリティ監査の一回が終わった |
| `human` | `retention_prune` | あなたが端末で期限切れの記録を削除した |
| `human` | `playbook_run` | 防護プレイブックを一回実行した |
| `human` | `kill_on`、`kill_off`、`gate_approve`、`gate_reject`、`gate_held`、`rollback`、`approved_by_human`、`rejected`、`seed` | 人が画面上で行ったこと |
| `kill-switch` | `refused`、`tick_refused`、`rollback_refused`、`gate_refused` | キルスイッチが止めたこと |

## 6. HTTP API

どの API もループバックアドレス上にだけあり、まずリクエストガードを通ります。

| メソッドとパス | リクエスト本文 | 返すもの | 副作用の有無 |
| --- | --- | --- | --- |
| `GET /api/bot` | — | 最初のあいさつ、`state`、在席しているインジェクション・ガード、GLM の状態 | なし |
| `POST /api/bot` | `{message, consent?, quiet?}` | `{text, mood, intent, state}`。`ideas` が付くこともある | その一文しだい。ハンドブック第 5 節を参照 |
| `POST /api/bot` | `{watch: true}` | `{watch: {log, failed, tasks, starts, users, tasksOk, startsOk, usersOk, held}, stack: {headline, blocked}, text}` | 本機を読む。ブレーカが当たったときは一回切断する |
| `GET /api/status` | — | キルスイッチ、適応度、ティック、一覧の長さ、モジュールの状態、提案 | なし |
| `GET /api/audit/export` | — | 監査を最大 500 件、古いものから新しいものへ。「这是演示账本」（これはデモの台帳です）という声明が付く | なし |
| `POST /api/kill` | `{on: true または false}` | `{killSwitch, catalogSize}` | キルスイッチを押す、または離す |
| `POST /api/governance` | `{id, verdict}`。`verdict` は `approved_by_human`。ほかの値はすべて却下とみなす | `{status, merged, catalogSize}` | 提案の状態を変える。マージはしない |
| `POST /api/modules/<slug>/run` | — | `{status, domainState, gateReason}` | そのモジュールを一巡走らせる |
| `POST /api/signals` | `{shape}`。値は `cadence`、`tool_burst`、`scope_creep` のどれか | その形状がどの政策、どの動作に分類されるか | なし。分類するだけ |
| `POST /api/tick` | — | `{refused, tick, slug, status}` | ティックを一つ進める |
| `GET /api/playbook` | — | 六つのプレイブックの定義と直近のセッション | なし |
| `GET /api/playbook?id=<セッション番号>` | — | 一回のセッション：状態、結論、一覧、各工程のレポート | なし |
| `POST /api/playbook` | `{playbook, text, title?}`。`text` はレポートの本文で、最大 400,000 文字。URL は受け取らない | `{id, status, verdict, glance, proposalMade}` | 本機を読み取り専用で読む。セッションを一件書く。検出を下書きしたときは保留中の提案を一件加える |

`state` の形: `{killSwitch, fitness, tick, catalogSize, pending}`。`mood` は `idle`、`watching`、`thinking`、`gated`、`kill` のどれかです。

## 7. 設定

すべて `.env` に書きます。データベースのパスを除いて、どれも書かなくてかまいません。

| 変数 | 既定値 | 役割 |
| --- | --- | --- |
| `DATABASE_URL` | `file:./dev.db` | SQLite ファイルの場所。`prisma/` からの相対パス |
| `ATHENA_PORT` | `3030` | 待ち受けポート。1024 から 65535。`.env` にもコマンドラインにも書ける。コマンドラインが優先 |
| `ATHENA_HOST` | `127.0.0.1` | バインドするアドレス。ほかの値に変えると、ログインのない API をネットワークに出すことになる。これも `.env` に書ける |
| `ATHENA_ALLOWED_HOSTS` | 空 | リクエストガードが追加で受け入れる `ホスト名:ポート`。カンマ区切り |
| `ZAI_API_KEY`（または `ZHIPU_API_KEY`、`GLM_API_KEY`） | 空 | 智譜 GLM-5.3 につなぐ |
| `GLM_LOCAL_URL` | `http://127.0.0.1:8080` | 本機の GLM サービス。それが本当に GLM モデルを一覧に出すときだけ使う |
| `DEEPSEEK_API_KEY` | 空 | DeepSeek 公式 API につなぐ |
| `DEEPSEEK_MODEL` | `deepseek-chat` | DeepSeek API で使うモデル名 |
| `HF_TOKEN`（または `HUGGING_FACE_HUB_TOKEN`） | 空 | DeepSeek の席に Hugging Face Router を通らせる |
| `ATHENA_USER_DATA` | 空 | デスクトップシェルの設定ディレクトリ。設定するとこのディレクトリを使い、既定のものと混ざらない。同じコンピュータで二つ目の Athena を動かすときに使う |
| `ATHENA_LIGHT_MODEL` | 空 | 本機に Qwen3 が複数あるとき、軽量の席でどれを使うかを指定する。`ollama list` に表示される完全な名前を書く。一覧にないもの、名前に qwen3 を含まないもの、未審査ウェイトのものは、どれも採用しない |
| `ATHENA_BACKUP_DIR` | 空 | 台帳のバックアップの置き場所。別のディスクのフォルダを指す |
| `ATHENA_BACKUP_PASSPHRASE` | 空 | 設定するとバックアップを暗号化する。12 文字以上 |
| `ATHENA_CANARY_DIRS` | 空 | 見張り用ファイルを追加で置くフォルダ。カンマ区切りの絶対パス |
| `ATHENA_RETENTION_DAYS` | `180` | 監査台帳を何日残すか。30〜3650。自動では削除しない |
| `ATHENA_HEADLESS_WATCH` | 有効 | `0` にすると、サーバー自身による毎分一回の見張りを止める |
| `ATHENA_DECOYS` | 有効 | `0` にすると、戸口の偽のページと、攻撃フレームワークの既定のユーザーエージェントの拒否を止める。数えることと見張りの発見はそのまま |
| `NEXT_TELEMETRY_DISABLED` | 起動スクリプトが `1` に設定する | Next.js の匿名利用統計 |

## 8. コマンド

| コマンド | 何をするか |
| --- | --- |
| `npm install` | 依存関係を入れ、Prisma クライアントを生成する |
| `npm run setup` | 初めて使うとき: `.env` を作り、データベースを作り、デモデータを入れる。何度実行してもよい |
| `npm run dev` | サービスを起動する（開発モード）。既定は `http://127.0.0.1:3030` |
| `npm run build` のあと `npm start` | ビルドしてから本番モードで起動する |
| `npm run serve` | ふだん使うとき：ビルドしてから本番モードで起動する。`npm run dev` は開発モードで、要求ごとにデバッグ用の記録を残すためメモリが増える一方になり、数日動かし続けると自分で止まる。つけたままにする使い方には向かない |
| `npm run bot` | デスクトップのウィンドウを開く |
| `npm run check` | 自己検査 |
| `npm run eval` | 防御評価。規則だけを走らせる |
| `npm run eval -- --model` | 防御評価。本機のモデルの読みも加える |
| `npm run eval -- --model --only final2` | 独立した作者が書いた FINAL-2 だけを走らせる。`final3` も同じ |
| `npm run eval:basics` | 点検の頼み方と報告の振り分けの確認。見ずに書かれた取り置きの試験セットを使う。振り分けるだけで、何も実行しない |
| `npm run db:seed` | デモデータだけを入れる |
| `npx tsx scripts/warm-guard.ts` | インジェクション分類器を一回強制的に較正し、成績を表示する |
| `npm run audit:security` | このリポジトリのセキュリティ監査の直近の結果。`-- recon` で偵察だけ、`-- hunt 4` で先頭 4 単位を探索、`-- import <ディレクトリ>` でコーディングエージェントの回を取り込む |
| `npm run basics` | 基本対策の点検。`-- item <項目>` で 1 項目だけ、`-- backup` で台帳のバックアップと復元の演習、`-- verify` で演習をもう一度、`-- prune --yes` で期限切れの記録を削除、`-- canary` で見張り用ファイルを確かめる |
| `npm run playbook` | 防護プレイブック。`-- protect <ファイル>` は脅威レポートを一つ入れて四つの答えを出す。`-- extract` と `-- detect` は前の工程だけ、`-- paths`、`-- posture`、`-- investigate` はレポートなし、`-- sessions` と `-- show <番号>` はこれまでのセッションを見る |

## 9. 自己検査と評価

**自己検査**（`scripts/self-check.ts`）は決定的で、ネットワークもモデルも要りません。調べるのは境界が壊されていないかどうかです。例えば次のとおりです。

- モジュールが二十二個、実行器の一覧が十五個で、禁止項目がそろっている。
- 攻撃の言い回し、攻撃ツール、ファジング、能動探査がすべて拒否される。
- 所有者が自分は攻撃されていると言っても、拒否されない。
- 認識できる計測が正しいモジュールに届く。雑談、質問、定例作業は実行を引き起こさない。
- キルスイッチの状態を尋ねても、押されることはない。現状を尋ねると計測値が返る。
- モデルの読み: 一覧にないラベルや、でっち上げた根拠は捨てられる。
- 根拠のない「没事」（問題ない）は検証で止められる。計測値の足場は返答に出てこない。
- リクエストガードが、どの種類のリクエストを通し、どれを拒否するか。
- Linux の計測値のパーサ（見本のテキストで試す。実際の事象には頼らない）。
- 起動設定が、既定ではループバックだけにバインドする。
- セキュリティ監査：変更されたスキルのファイルは拒否される。台帳と記録はスキルの検証器を通る。実行の結果がない結論は「検証待ち」にしかならない。監査するのはこのリポジトリだけ（詳しくは [SECURITY-AUDIT.ja.md](SECURITY-AUDIT.ja.md)）。
- 基本対策の点検：ポートとパッチの出力の解析。鍵の値がどの計測にも現れない。偽の時計での回数制限。1 バイト変えたバックアップは復元の演習を通らない。見張り用ファイルは書き換え・削除・改名のどれでも作動する。データの削除は明示的な命令のときだけ（詳しくは [AI-ERA-BASICS.ja.md](AI-ERA-BASICS.ja.md)）。
- 防護プレイブックと戸口：レポートを読むとき、バージョン番号をアドレスと読まず、普通のリンクを指標にしない。読めなかった読み取りを「ない」とみなさない。12 万行のログでも再生は数秒で終わる。下書きは有効にならず、保留中の提案を一件だけ残す。戸口の記録には相手が送った文字が一字もない。戸口の発見は十五の動作の中に収まる（詳しくは [THREAT-PLAYBOOKS.ja.md](THREAT-PLAYBOOKS.ja.md)）。

**評価**（`scripts/defense-eval.ts`）が答えるのは「役に立つかどうか」です。防御側が言いそうな文をまとめて同じ判定に一通り通しますが、動作は何も実行しません。文、グループ分け、測り方は [DEFENSE-EVAL.ja.md](DEFENSE-EVAL.ja.md) を見てください。

コードを変えたあとは、少なくとも次の三つを実行してください。

```bash
npx tsc --noEmit     # 型チェック
npm run check        # 自己検査
npm run build        # 本番ビルド
```
