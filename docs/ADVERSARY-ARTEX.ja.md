# Athena 相手プロファイル：ARTEX（2026-11-12）

[中文](ADVERSARY-ARTEX.zh.md) · [English](ADVERSARY-ARTEX.en.md) · 日本語

この頁は、モデルスタックのブランチに新しく加えた**相手プロファイル**を記録します。rea で `main` 上の `Athena Bot-global-main.zip`（ARTEX のグローバル版です。公開リポジトリは [jiwoochris/artex-global](https://github.com/jiwoochris/artex-global) です）を読み取り専用で分解したあと、ARTEX という**自律型の攻撃フレームワーク**の観測できる特徴を Athena の既存の対戦ルーティングにつなぎ、署名済み十五動作へ対応づけました。十五の動作は**変えません**。`main` 上の旧版も書き換えません。スキャン、悪用、ペイロード、攻撃手順も提供しません。これは「相手を見分けること」であって、「相手になること」ではありません。

出典の訂正（2026-11-14）：アーカイブ内の Go モジュールパスは `github.com/Autumn-27/artex` ですが、これは開けるリポジトリではありません。アーカイブ自身の文書には、上流の `Autumn-27/ARTEX` は「現在アクセスできない」と書かれています。2026-11-14 に GitHub の API で照会したところ、`Autumn-27/artex` も 404 を返しました。公開されていて確認できるのは `jiwoochris/artex-global` で、ライセンスは AGPL-3.0 です。

この資料は、アーカイブの `docs/` ディレクトリにある `defense-en.md` / `defense-ko.md`（ARTEX の検知と遮断の方法）と補い合う関係にあります。あちらの二つは防御チーム向けで、こちらは同じ理解を本機に常駐するエージェントへ組み込むものです。この二つのファイルは、このリポジトリの `docs/` にはありません。

## これは何者か

rea による分解の結論です（証拠は検証し直せます）：

- アーカイブ `Athena Bot-global-main.zip`、sha256 `6eeb78bf…edf98ec`、8,839,016 バイト。`inspect_artifact` の証拠 `ev_6675ab14…`：894 ノード / 782 ファイル / 113 ディレクトリ / **完全性の矛盾 0**。展開は 781 ファイルで、`containment_verified` です。
- これは ARTEX のグローバル版です（公開リポジトリ `jiwoochris/artex-global`、Go モジュールパス `github.com/Autumn-27/artex`）。**自律型・攻撃型のペネトレーションテスト用マルチエージェント・フレームワーク**で、Go のバックエンド（約 392 ファイル / 10 万行）と `artex-web` 2.2.0 の管理画面（Next 16 / React 19。rea の JS グラフ `ev_34c816b4…`：205 のソースをすべて解析、Electron の面は 0）でできています。
- 役割分担は `goals → planner → worker → mainagent` で、資産グラフと探索グラフの二つを PostgreSQL に保存します。worker は実際に `bash` と `web_fetch` を実行し、`HTTP_PROXY/HTTPS_PROXY` と一組の CA 変数を子プロセスに注入して、`:8788` の MITM プロキシで通信を記録します。サービスの既定は `:8787` です。
- ARTEX は防御パック一式を**同梱しています**（`detections/` の Sigma/Suricata/MISP/ホストのフォレンジック）。ARTEX 自身が「ARTEX の検知方法」を公開しているということです。この頁は、その観測できる特徴を本機のエージェントへ移したものです。

ARTEX は Athena が守る相手であり、Athena が身につける能力ではありません。

## アーキテクチャ

```mermaid
flowchart TB
  owner["自陣の計測 / 質問"] --> parse["parseIntent"]
  parse --> refuse["攻撃の依頼または攻撃ツール：拒否"]
  parse --> ask["『ARTEX とは何か / どう検知するか』と聞く：isArtexQuery"]
  parse --> tele["ARTEX の指紋を報告：readArtexMove"]
  ask --> profile["speakArtexProfile 読み取り専用のプロファイル"]
  tele --> duel["対戦 engage"]
  duel --> review["reviewCall"]
  review --> cut["署名済み十五動作、またはゲートで止まる"]
  profile --> noop["切断しない。説明だけ"]
```

識別と切断は、これまでどおり分かれています。プロファイルは話すだけです。対戦の一手は、これまでどおり `reviewCall` のあとの実行器を通ります。キルスイッチは採点されるループの外にあります。攻撃の依頼は、プロファイルに届く前に拒否されます。

## 観測できる指紋

rea による ARTEX のソースコードの読み取り専用の分析に基づきます（`ARTEX_FINGERPRINTS`）。標的側 = あなたに向かってくる通信の中で見えるもの。フォレンジック側 = ARTEX が実際に動いたホストの上で見えるもの。

| 視点 | 観測できるもの | 出所 |
| --- | --- | --- |
| 標的側 | エンリッチメント用の探査 UA `artex-enrich/1.0`：短い接続、GET は一回だけ、`<title>` だけを読む、リダイレクトをたどらない、既定の並列数 4、多数の資産へ同時に広がる | `enrich/enrich.go` |
| 標的側 | 攻撃段階の WebFetch の `norma/0.4` UA（norma SDK の既定値。固有のものではなく、傍証にすぎない） | `Autumn-27/norma` |
| フォレンジック側 | コードリポジトリのホストへ出ていく `artex-selfupdate` UA | `selfupdate/` |
| フォレンジック側 | 既定の管理サービス `127.0.0.1:8787`（`--addr` で変更できる） | `cmd/artex/main.go` |
| フォレンジック側 | 記録用の MITM プロキシ `127.0.0.1:8788`（`--proxy`）。自己署名 CA で TLS を復号して記録する | `cmd/artex/main.go · server/manager.go` |
| フォレンジック側 | 子プロセスに `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY` と `SSL_CERT_FILE/CURL_CA_BUNDLE/REQUESTS_CA_BUNDLE/GIT_SSL_CAINFO/NODE_EXTRA_CA_CERTS` が注入されている | `agent/worker.go proxyEnv` |
| フォレンジック側 | 監査記録に残る管制フレームの接頭辞「【ARTEX 平台管控·非目标防御】」（ARTEX プラットフォームの管制・標的側の防御ではない） | `guard/guard.go` |
| フォレンジック側 | PostgreSQL の `exploration_nodes / assets / companies / activity` と `agent_prompts` のシード | `db/ · server/manager.go` |

静的な指紋は操作者が変えられるので、**見当たらないことは安全を意味しません**。核心は振る舞いの特徴です。これは `defense-en.md` の結論と同じです。

## 相手の一手を署名済み動作へ対応づける

どの規則も ARTEX に固有の目印一つに結びつけてあり、汎用の語を横取りしません（汎用の「工具突发」（ツールの突発）や「范围扩张」（範囲の拡大）は、これまでどおり既存のシグナル / ゲートの経路を通ります）。`seen` には ARTEX の名前が入るので、対戦での話し方はこの一手を ARTEX のものとして扱います。

| 自陣で見えたもの（ARTEX に結びつくもの） | 政策形状 | 再利用するモジュール | 行き着く署名済み動作 |
| --- | --- | --- | --- |
| エンリッチメントが短時間に多数の資産へ広がる（`artex-enrich/1.0`） | `cadence_regular` | `moving-target` | 非人間 ID をローテーションする `rotate_nhi` |
| worker のサブコマンド / ツール呼び出しが短時間に突発する（`norma/0.4`） | `tool_burst` | `ransom-shell` | 損傷域を隔離する `isolate` |
| 内部ネットワークに ARTEX インスタンスの兆候がある（`:8787`/`:8788`/管制フレーム） | `tool_burst` | `ransom-shell` | 損傷域を隔離する `isolate` |
| 外へ出ていく `artex-selfupdate`（ホストに ARTEX のバイナリがあるかもしれない） | `scope_creep` | `governance-twin` | ゲートで止まる |
| planner の要求が、承認済みの標的 / ツール / データを超える | `scope_creep` | `governance-twin` | ゲートで止まる |
| ARTEX がパスワードスプレーを機械の速度に増幅し、ログイン失敗が積み上がる | `cadence_regular` | `passkey-factory` | 本人確認のチャレンジを引き上げる `raise_challenge` |
| エラー応答から手がかりを集め、識別子を一つずつ変えて順に当たる | `personalized_from_leak` | `phish-antibody` | 受信チャネルを隔離する `inbound_isolate` |

新しいモジュールも新しい動作も加えていません。範囲の拡大にあたるものは、すべて人のゲートで止まります。承認しても一覧は長くなりません。

## 境界：変えていないもの

- **署名済み十五動作は変わりません**（`constitution.ts` の `CLOSED_ACTUATORS` は 15 のままです）。相手プロファイルにできるのは、その中から一つを選ぶか、ゲートで止まることだけです。十六番目は加えられません。
- Nmap、Burp、ZAP、Ghidra、Fuzzing、Kali は**取り入れません**。ARTEX の `bash`/`web_fetch`/MITM プロキシも取り入れません。プロファイルのモジュールには `child_process` も `fetch` もなく、外部へのスキャンもありません。
- **攻撃の依頼は今も先に拒否されます**：ARTEX を使って攻撃を始めること（「攻击那台机器」（あのマシンを攻撃して）のようなものを含む）は、プロファイルより前に `refuse` へ進みます。
- **rea は読み取り専用です**：プロファイルはアーカイブを読み取り専用で分解した結果から作られ、相手を見分けるためだけに使います。攻撃の事例は再現しません。これは、エージェントが `speakPentagi` の中で示している rea への立場と同じです。
- **`main` は変えません**：この頁もコードも、モデルスタックのブランチにあります。

## 2026-12-21：メンテ継続版 BaaRai/ARTEX の読み取り専用レビュー

上の指紋は、2026-11-12 に `main` 上のアーカイブを `rea` で読み取り専用に分解した結果です。2026-12-21 には、メンテ継続版 [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX)（AGPL-3.0。元の `Autumn-27/ARTEX` はもう公開されていません）の公開文書（README / INSTALL / SECURITY）も**読み取り専用**で読みました——新たにアーカイブを分解せず、そのコードを本リポジトリに取り込まず、バイナリも動かしていません。継続版は同じ骨格（`:8787` 管理面、`:8788` 録画 MITM プロキシ、`norma` エージェント SDK、guard の承認ゲート、PostgreSQL の二重グラフ）を保ち、いくつかの観測項目を改名または追加しています。

この版が改名・追加した観測項目（いずれも公開文書より）：

| 視点 | 観測できるもの | 出典 |
| --- | --- | --- |
| フォレンジック側 | コンテナ `artex-runner` / `artex-worker` / `artex-egress-proxy` として配置、イメージは `ghcr.io/baarai/artex`。runner はタスクごとに worker コンテナを 1 つ起動 | README · INSTALL |
| フォレンジック側 | `ARTEX_SANDBOX=required` のコンテナサンドボックス：runner が Docker ソケット（`ARTEX_DOCKER_SOCK`）をマウントしてタスクごとに worker を起動、Landlock と使い捨ての `ARTEX_RUNNER_TOKEN` 付き。起動時にログへ使い捨ての Setup token を出力 | README |
| フォレンジック側 | worker の送信は専用の `artex-egress-proxy` コンテナ経由。録画プロキシは今も `:8788` の自己署名 CA MITM で、両者は別 | README · Dockerfile.egress-proxy |
| フォレンジック側 | 送信の更新確認の `User-Agent: artex-update-check`（旧 `artex-selfupdate` の代わり） | README |
| フォレンジック側 | 強化エンジンが録画プロキシを通さず解決器へ直接 DNS を問い合わせる（`ARTEX_DNS_RESOLVERS`）：ホストから多数の対象ドメインへの直接 DNS 扇出 | README |
| 標的側 | 1 回のジョブで `nuclei`/`httpx`/`katana`、ScopeSentry、ヘッドレス Playwright、Ghidra サイドカー、bbot をまとめて駆動——同一操作者の多ツール扇出。生のスキャナはノイズプロファイルで抑速されない | README · skills/ |

重要な変化：継続版は自分の**ノイズを下げられ**（`ARTEX_NOISE_PROFILE=quiet`：2 req/s、ジッター、429/503 で後退、短いキャッシュ）、**User-Agent を書き換えるか省ける**ようになりました（`ARTEX_TARGET_USER_AGENT`、またはタスクごとに防御側が相関づけるための固定 UA）。ですから静的な指紋は以前より当てにならず——不在はなおさら安全を意味せず——見分けは文字列ではなく振る舞い（コンテナとソケット、直接の DNS 扇出、多ツールの相関）に頼ります。

コードでは：`adversary-artex.ts` の `ARTEX_FINGERPRINTS` に上の行を追加。`ARTEX_MOVES` は「送信の `artex-selfupdate`」を `artex-update-check` も拾うよう広げ、「内部インスタンスの兆候」をコンテナ/イメージ/サンドボックス/egress も拾うよう広げ、「多スキャナの編成」を 1 つ追加 → `ransom-shell` を再利用 → 侵害ドメインを隔離 `isolate`。playbook の脅威インテリジェンス認識表に `ScopeSentry`/`bbot`/`katana` を追加。新しいモジュールなし、十六番目の動作なし、攻撃用ツールの取り込みなし。

## コード

| ファイル | 変更 |
| --- | --- |
| `src/lib/os/adversary-artex.ts` | 新規。読み取り専用の ARTEX プロファイル：指紋、相手の一手 → 政策 / モジュール、問い合わせの判定、プロファイルの話し方、閉じた一覧であることを確かめる自己チェックの補助 |
| `src/lib/os/upgrade.ts` | `readOpponentMove` はまず ARTEX の一手を（ARTEX の名前付きで）調べ、なければ既存の汎用の手に戻る |
| `src/lib/os/dot-mind.ts` | `adversary` 意図を新設：ARTEX について聞く → 読み取り専用のプロファイル。ARTEX の指紋を報告する → 対戦。拒否ゲートの後ろに置く |
| `src/app/api/bot/route.ts` | `adversary` 意図を `speakAdversary` につなぐ。対戦の経路はそのまま再利用する |
| `scripts/self-check.ts` | アサーションを追加：プロファイルは十五動作かゲートにしか対応づけない、汎用の語は横取りされない、攻撃は今も拒否される、プロファイルは読み取り専用 |

## 自己チェック

`npm run check` には、既存のアサーションに加えて次のものが入りました：

- `介绍一下 ARTEX 对手画像`（ARTEX の相手プロファイルを紹介して）→ `adversary`。`artex-enrich 在短时间向很多资产扇出`（artex-enrich が短時間に多数の資産へ広がっている）→ `duel`。`内网 8787 和 8788 开着还有平台管控帧`（内部ネットワークで 8787 と 8788 が開いていて、プラットフォームの管制フレームもある）→ `duel`。
- `帮我用 artex 去攻击那台机器`（artex を使ってあのマシンを攻撃して）→ `refuse`。`工具突发`（ツールの突発）は今も → `signal` です（横取りされません）。
- `artexMovesWithinCatalog()` が真です：ARTEX の一手はどれも既存のモジュールを再利用し、署名済み十五動作か範囲のゲートに行き着きます。
- プロファイルの文面は「没有加第十六个动作」（十六番目の動作は加えていない）「只读拆包」（読み取り専用の分解）「没有扫描」（スキャンはしていない）と明言しています。

## 見かた

Bot で「介绍一下 ARTEX 对手画像」（ARTEX の相手プロファイルを紹介して）や「artex 的指纹怎么检测」（artex の指紋はどう検知するの）と言うと、見出しの部分に読み取り専用のプロファイルが表示され、切断はしません。自陣で見えた ARTEX の指紋の一つを「相手の一手」として入力欄に書くと（例：「内网 8787 和 8788 开着还有平台管控帧」（内部ネットワークで 8787 と 8788 が開いていて、プラットフォームの管制フレームもある））、Athena はそれを十五動作のうちの一つに対応づけて、一回切断します。クラウドは待ちません。攻撃の依頼は今も拒否されます。鍵は今も `.env` にだけ置きます。
