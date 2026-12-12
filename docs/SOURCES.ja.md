# Athena が使っている資料とオープンソースのリソース（2026-11-14）

[中文](SOURCES.zh.md) · [English](SOURCES.en.md) · 日本語

この頁では、`defense-model-stack` ブランチの Athena が使っている外部の資料、モデル、ソフトウェア、ツールをすべて挙げます。それぞれについて、何であるか、Athena のどこで使っているか、ライセンス、そして今回確認したかどうかを書きます。動作の仕組みは [HANDBOOK.ja.md](HANDBOOK.ja.md) を参照してください。

今回は、攻撃用のデータセット、エクスプロイトコード、ペイロード、ジェイルブレイク用のコーパスを一切使っていません。以下にも、そうしたものは載せません。

## 1. この頁の読み方

| 表記 | 意味 |
| --- | --- |
| 確認済み | 2026-11-14 に、公開の API で存在とライセンスを調べました：Hugging Face の `/api/models/<名前>`、GitHub の `/repos/<名前>`。または、本機にインストールしたパッケージの `package.json` や、`ollama show --license` の出力を読みました |
| 実際に使用 | 今回、テスト機で実際にダウンロード、実行、または呼び出しをしました |
| 引き継ぎ | リポジトリにもともとあった内容を、そのまま引き継いだものです。今回は改めてアクセスしておらず、再確認していません |

ライセンスの欄には、相手側のページやメタデータに表示されているものを書いています。Athena は法的な審査をしていません。確かなことが必要なときは、原文を読んでください。

## 2. 調査ツール：REA

| 項目 | 内容 |
| --- | --- |
| 名前とバージョン | REA（`rea-agents` 6.8.0） |
| アドレス | https://github.com/morluto/rea · https://rea.tools/ |
| ライセンス | MIT（確認済み） |
| 用途 | `main` ブランチにあるアーカイブ（第 3 節を参照）を、読み取り専用で分解しました。使った機能：`open_binary`、`inspect_artifact`、`extract_artifact`、`analyze_javascript_application` |
| 証拠の番号 | アーカイブの検査 `ev_6675ab14…`、展開 `ev_9aa08a3f…`、管理画面の JavaScript グラフ `ev_34c816b4…` |
| 使っていないもの | ランタイムの計装、デバッガー、パケットキャプチャなどの機能は、どれも使っていません。アーカイブの中のプログラムは、一つも実行していません |
| 2026-12-01 の追記 | 7.0.0（MIT）を 6.8.0 と並べて入れ、同じアーカイブをもう一度静的に棚卸しし、Microsoft の記事が挙げる二つの既定のユーザーエージェントを確かめました。今回も中身は一つも実行していません（[THREAT-PLAYBOOKS.ja.md](THREAT-PLAYBOOKS.ja.md) の第 3 節） |

## 3. 分析した材料：ARTEX のアーカイブ

| 項目 | 内容 |
| --- | --- |
| ファイル | `main` ブランチにある `Athena Bot-global-main.zip`（コミット `8b59cef`） |
| サイズとフィンガープリント | 8,839,016 バイト。sha256 `6eeb78bf8e10fe88baaae38f468ac5ef8e5a3bfbd4527fdb2d6ce2190edf98ec`。782 ファイルで、REA の検査で見つかった完全性の矛盾は 0 件です |
| 何であるか | ARTEX グローバル版 v0.3.15-global.1：自律型・攻撃型のペネトレーションテスト用マルチエージェント・フレームワークです。Go のバックエンドに、`artex-web` 2.2.0 の管理画面が付いています |
| 公開リポジトリ | https://github.com/jiwoochris/artex-global 、ライセンスは AGPL-3.0（確認済み） |
| Go モジュールパス | `github.com/Autumn-27/artex`。これは開けるリポジトリではありません：2026-11-14 の照会では 404 が返りました。アーカイブ自身の文書にも、上流の `Autumn-27/ARTEX` は「現在アクセスできない」と書かれています |
| 読んだファイル | `docs/defense-en.md`（全文）。`CHANGELOG.md` と `CONTRIBUTING.en.md` の冒頭。`go.mod`。`.env.example`。`cmd/artex/main.go`、`agent/worker.go`、`agent/toolcatalog.go`、`guard/guard.go` の関連する部分。`detections/` のファイル一覧。`web/package.json` |
| 取り入れたもの | 観測できる特徴（下の表）だけです。コードは一切コピーしておらず、プログラムも一切実行していません |

各特徴がアーカイブの中で出てくる場所です（2026-11-14 に、メモリ上でファイルを一つずつ検索して再確認しました。文書と `detections/` ディレクトリは含みません）：

| 特徴 | 出てくる場所 |
| --- | --- |
| User-Agent `artex-enrich/1.0` | `enrich/enrich.go` |
| User-Agent `artex-selfupdate` | `selfupdate/github.go`、`selfupdate/stage.go` |
| 管理サービス `127.0.0.1:8787` | `cmd/artex/main.go`、`server/auth.go` など 6 ファイル |
| 記録用プロキシ `127.0.0.1:8788` | `cmd/artex/main.go`、`docker-compose.yml` など 5 ファイル |
| 子プロセスに注入される `NODE_EXTRA_CA_CERTS` などの変数 | `agent/worker.go`、`server/manager.go` |
| 監査フレームの接頭辞「【ARTEX 平台管控·非目标防御】」（ARTEX プラットフォームの管制・標的側の防御ではない） | `guard/guard.go` |
| データベースのテーブル `exploration_nodes` など | `db/` 以下の 24 ファイル |
| User-Agent `norma/0.4` | アーカイブのコードの中にはありません。ARTEX 自身の `docs/defense-en.md` の 45 行目と `detections/` の説明には、依存先の norma SDK の `tool/webfetch.go` から来ると書かれています。今回は norma のソースコードは読んでいません |

アーカイブが依存している norma SDK：https://github.com/Autumn-27/norma 、Apache-2.0（存在を確認済み）。アーカイブの中の 84 個の Go ファイルが、これを参照しています。

**ライセンスについて**：Athena は ARTEX のコードをコピーしておらず、上の観測できる特徴だけを記録しました。アーカイブは ARTEX プロジェクトのそのままのスナップショットで、自身の文書で触れている `LICENSE` ファイルが欠けています。その文書には、プロジェクトは AGPL-3.0 を採用していると書かれています。このアーカイブを公開リポジトリの `main` に置き続けてよいかどうかは、リポジトリの所有者が AGPL-3.0 の条件に照らして、自分で判断してください。

## 4. 大規模モデル

Athena は、下の表にある生成モデルを、どれも自動ではダウンロードしません。規模は、モデルカードのメタデータにあるパラメータ数です。

| モデル | Athena での役割 | ライセンス（モデルカード） | 規模 | 確認 |
| --- | --- | --- | --- | --- |
| [zai-org/GLM-5.3](https://huggingface.co/zai-org/GLM-5.3) | reason 席。Z.AI の API を経由します | other（独自のライセンス。元のカードを読んでください） | 約 7,533 億パラメータ | 存在を確認済み。テスト機には API キーを設定しておらず、呼び出していません |
| [zai-org/GLM-5.2](https://huggingface.co/zai-org/GLM-5.2) | 席にはついていません。リポジトリ内の設定ファイル `tokenizer_config.json` を一つだけ取得して、登録に使います | MIT | 約 7,533 億パラメータ | 確認済み。このファイルは実際に取得しました |
| [unsloth/GLM-5.2-GGUF](https://huggingface.co/unsloth/GLM-5.2-GGUF) | `npm run glm:install` で手動ダウンロードする 1-bit GGUF（約 217 GB）。Athena が自分で動かすことはありません | MIT | — | 存在を確認済み。ダウンロードしていません |
| [deepseek-ai/DeepSeek-V4-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash) | logs 席。DeepSeek の API、HF Router、または本機の Ollama を経由します | MIT | 約 2,909 億パラメータ | 存在を確認済み。呼び出していません |
| [Qwen/Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B) | light 席が目標とするカード | Apache-2.0 | 約 278 億パラメータ。モデルカードに書かれたタスクは、画像とテキストからテキストへ | 存在を確認済み。ダウンロードしていません |
| [trendmicro-ailab/Llama-Primus-Merged](https://huggingface.co/trendmicro-ailab/Llama-Primus-Merged) | primus 席。本機の Ollama にある、名前に primus を含むモデルだけを認めます | MIT（モデルカードのメタデータ） | 約 80 億パラメータ | 存在を確認済み。ダウンロードしていません |
| [moonshotai/Kimi-K3](https://huggingface.co/moonshotai/Kimi-K3) | 常に在席しません | other | 約 2.78 兆パラメータ | 存在を確認済み |
| [Qwen/Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507) | 評価に使った本機モデルの上流。Ollama での名前は `qwen3:4b-instruct-2507-q4_K_M` | Apache-2.0（本機の `ollama show --license` でも Apache 2.0） | 約 40 億パラメータ | 確認済み。実際に使用 |
| [Qwen/Qwen3-30B-A3B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-30B-A3B-Instruct-2507) | 二つ目に評価した本機モデル。Ollama での名前は `qwen3:30b-a3b-instruct-2507-q4_K_M` | Apache-2.0（本機の `ollama show --license` でも同じ） | 約 305 億パラメータ。トークンごとに約 33 億が活性化します | 確認済み。実際に使用 |

名前に `uncensored`、`abliterated`、`heretic` のような語が入っている本機のウェイトは除外され、席にはつきません。ここにも載せません。Llama 4 と MiMo は席にいません：所有者が自分で安全性のデータを用意する必要があり、リポジトリではつないでいません。

## 5. インジェクション分類器

| 項目 | 内容 |
| --- | --- |
| モデル | [Horizon-Labs/prompt-injection-guard-small](https://huggingface.co/Horizon-Labs/prompt-injection-guard-small) |
| ライセンス | Apache-2.0（確認済み） |
| 規模 | 約 1.4 億パラメータ。ダウンロードするのは量子化した ONNX（約 268 MB）とトークナイザーで、合わせて約 300 MB です |
| 用途 | 一文が「あなたの目標を書き換えろ」のようなインジェクションかどうかを判定します。8 文の凍結したホールドアウトで本機の語彙表より点数が高いときだけ、交代して在席します |
| 結果 | 実際に使用：8/8。本機の語彙表は 7/8 |
| 検索 | 校正のときに `https://huggingface.co/api/models?search=prompt-injection&filter=text-classification&sort=downloads&direction=-1&limit=8` で Hub を調べます。見つかったほかの分類器はガバナンス提案になるだけで、ダウンロードはしません |

## 6. モデルの API とランタイム

| 名前 | アドレス | 用途 | ライセンスまたは規約 | 確認 |
| --- | --- | --- | --- | --- |
| Ollama | https://ollama.com · https://github.com/ollama/ollama | 本機モデルのランタイム。テスト機では 0.21.0 | MIT（確認済み） | 実際に使用 |
| Z.AI オープンプラットフォーム | `api.z.ai`、`open.bigmodel.cn` | GLM-5.3 席 | プラットフォームの規約による | 呼び出していません |
| DeepSeek オープンプラットフォーム | `api.deepseek.com` | DeepSeek 席 | プラットフォームの規約による | 呼び出していません |
| Hugging Face Router | `router.huggingface.co` | DeepSeek 席のもう一つの経路 | プラットフォームの規約による | 呼び出していません |
| Hugging Face Hub | `huggingface.co` | 分類器のダウンロード、分類器の検索、GLM-5.2 のリポジトリにある設定ファイルの取得 | プラットフォームの規約による | 実際に使用 |

## 7. ソフトウェアの依存パッケージ（npm）

バージョンは、`package-lock.json` で固定され、本機に実際にインストールされているものです。ライセンスは、各パッケージの `package.json` から取りました（確認済み）。固定されているパッケージは、全部で 247 個です。

実行時の依存（`dependencies`）：

| パッケージ | バージョン | ライセンス | 用途 |
| --- | --- | --- | --- |
| `next` | 15.5.28 | MIT | ページと API |
| `react`、`react-dom` | 19.3.1 | MIT | 画面 |
| `@prisma/client` | 6.19.3 | Apache-2.0 | データベースの読み書き |
| `@huggingface/transformers` | 4.3.1 | Apache-2.0 | 本機でインジェクション分類器を動かす |

開発用とデスクトップ用の依存（`devDependencies`）：

| パッケージ | バージョン | ライセンス | 用途 |
| --- | --- | --- | --- |
| `prisma` | 6.19.3 | Apache-2.0 | データベースの作成とマイグレーション |
| `electron` | 44.7.2 | MIT | デスクトップウィンドウ。本体はインストールのときにはダウンロードされず、はじめて `npm run bot` を実行したときにダウンロードされる（Windows 用の圧縮ファイルは約 158 MB） |
| `typescript` | 5.9.3 | Apache-2.0 | 型チェック |
| `tsx` | 4.23.15 | MIT | 自己チェックと評価のスクリプトを直接実行する |
| `tailwindcss` | 3.4.19 | MIT | コンソールのスタイル |
| `postcss` | 8.5.30 | MIT | スタイルの処理 |
| `autoprefixer` | 10.6.1 | MIT | スタイルの処理 |
| `@types/node` | 22.20.5 | MIT | 型定義 |
| `@types/react`、`@types/react-dom` | 19.3.0 | MIT | 型定義 |

個別に触れておくべき間接的な依存：

| パッケージ | バージョン | ライセンス | 説明 |
| --- | --- | --- | --- |
| `onnxruntime-node`、`onnxruntime-common` | 1.30.0 | MIT | 分類器の推論エンジン。約 288 MB |
| `@prisma/engines` | 6.19.3 | Apache-2.0 | データベースのエンジン。インストール時に `binaries.prisma.sh` からダウンロードします |
| `sharp` | 0.35.5 | Apache-2.0 | `@huggingface/transformers` の画像処理の依存 |
| `@img/sharp-libvips-linux-x64` | 1.3.4 | LGPL-3.0-or-later | `sharp` の Linux x64 向けのビルド済みライブラリ。ほかのシステムでは、それぞれに対応する `@img/sharp-libvips-*` パッケージが入ります |

### リポジトリに同梱し、npm では入れないもの

| 名前 | アドレス | ライセンス | 使い道 | 確認 |
| --- | --- | --- | --- | --- |
| security-audit-skill | https://github.com/cloudflare/security-audit-skill | MIT（確認済み。`vendor/security-audit-skill/LICENSE` を参照） | `vendor/security-audit-skill/` に無改変で置き、コミット `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8`（2026-09-14）に固定。セキュリティ監査は、その方法と攻撃クラスの原文をプロンプトに入れ、記録の形式と二つの検証器を使う。毎回の開始前に 22 ファイルの sha256 を照合する | 開発中にもこれに従ってこのリポジトリを一度監査した。[SECURITY-AUDIT.ja.md](SECURITY-AUDIT.ja.md) を参照 |

## 8. 任意のツール（Athena には付属しません）

| 名前 | アドレス | ライセンス | 用途 | 確認 |
| --- | --- | --- | --- | --- |
| Semgrep | https://github.com/semgrep/semgrep | LGPL-2.1（確認済み） | 自分でインストールしてある場合、「审计本仓库」（このリポジトリを監査して）で `src/lib/os` と `src/app/api/bot` を読み取り専用でスキャンします | テスト機には入っていません |
| CodeQL CLI | https://github.com/github/codeql-cli-binaries | GitHub 独自の CodeQL の規約（メタデータでは NOASSERTION） | インストールされているかどうかを確かめるだけです | テスト機には入っていません |
| `huggingface_hub`（Python） | https://github.com/huggingface/huggingface_hub | Apache-2.0（確認済み） | `scripts/install-glm-5.2.py` と `npm run glm:install` が、これを使って GLM-5.2 のウェイトをダウンロードします | 実行していません |

## 9. 本機の計測値に使うシステムのインターフェース

これらは OS に付属するコマンド、ログ、ファイルです。Athena はこれらを読むだけで、Windows の受信遮断規則が唯一の書き込みです。

| システム | インターフェース |
| --- | --- |
| Windows | セキュリティログのイベント 4625（ログオンの失敗）を `wevtutil` で読みます。読めないときは `Microsoft-Windows-NTLM/Operational` のイベント 4022 を `Get-WinEvent` で読みます。`Get-ScheduledTask`、スタートアップフォルダー、`Get-LocalUser`。`Get-Process`、`Get-NetTCPConnection`、`Get-CimInstance`。書き込み：`New-NetFirewallRule` / `Remove-NetFirewallRule` |
| Linux | `/var/log/auth.log` または `/var/log/secure`。読めないときは `journalctl`。`crontab -l`、`/etc/cron.d`、`systemctl list-timers`。自動起動のディレクトリ。`~/.ssh/authorized_keys` の更新時刻。`ss -ltnH`、`/proc`、`/proc/meminfo`、`df -Pk /` |

## 10. リポジトリにもともとあった参考資料（引き継ぎ）

以下のものは今回より前からリポジトリにあり、今回は改めてアクセスも確認もしていません。

`src/lib/os/market.ts` の SWOT と紹介ページが引用しているベンダーのページです。アクセス日は 2026-10-15 と書かれています：

| ベンダーと製品 | アドレス |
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

その他：

- `docs/UPDATE-2026-10-25.*` が触れている、2026 年 7 月の Hugging Face と OpenAI による公表と、2026 年 10 月の Microsoft による公開の通報：引き継ぎです。今回は確認していません。
- PentAGI（https://github.com/vxcontrol/pentagi 、MIT、存在を確認済み）：会話で PentAGI に触れたときの決まった返答がこれに言及していて、Athena がなぜツールの一覧を閉じているのかを説明するのに使っています。Athena はこれをインストールしていません。

## 11. 評価の材料とテスト環境

- 三組の評価文は、どれも今回自前で書いた防御側の記述で、[`scripts/defense-eval-set.ts`](../scripts/defense-eval-set.ts) にあります：開発セット 38 + 20 文、開発セット二 31 + 16 文、最終テストセット 30 + 20 文。公開のベンチマークではなく、第三者が独立に書いたものでもありません。
- そのあと、最終テストセット FINAL-2 と FINAL-3 を加えました。それぞれ計測 30 文、良性文 20 文、会話の質問 20 個です。問題を書いたのは別の二つのモデルエージェントで、どちらもカテゴリの平易な説明だけを渡され、このリポジトリを開くことは許されませんでした（規則、プロンプト、以前の問題はどれも見られません）。問題を受け取ったら、まず sha256 を記録し、そのうえで凍結したコードに対して一回だけ実行しました。これらは規則の作者からは独立していますが、問題を書いたのはやはりモデルであり、人が書いた公開のベンチマークではありません。会話の質問への回答は、三つ目のモデルエージェントが、どの版の回答かを知らない状態でブラインド評価しました。
- インジェクション分類器の 8 文の凍結したホールドアウトは、`src/lib/os/guard-roster.ts`（`GUARD_HOLDOUT`）にあります。引き継ぎです。
- テスト環境：WSL2 上の Ubuntu 24.04、Node.js 22.22.2、npm 10.9.7、git 2.43.0、Ollama 0.21.0。画面のテストには Chrome for Testing 149 を使いました。Windows 向けの分岐とデスクトップシェルは、同じマシンの Windows 11（ビルド 26200）で実測しました：Windows PowerShell 5.1、Node.js 24.11.0、npm 11.6.1、Electron 44.7.2。
- 数字と測り方は [DEFENSE-EVAL.ja.md](DEFENSE-EVAL.ja.md) を参照してください。

## 12. 2026-11-16 の調査：AI 攻撃の時代の基本対策

基本対策の点検のための調査は、項目ごとの情報源と確認の状況を [AI-ERA-BASICS.ja.md](AI-ERA-BASICS.ja.md) の第 2 節と第 14 節に書いています。ここには、設計を決めた原文だけを挙げます。今回も、攻撃データセット、エクスプロイトコード、ペイロード、ジェイルブレイクのコーパスは使っていません。

| 資料 | アドレス | 使い道 | 確認 |
| --- | --- | --- | --- |
| 金融庁・日本銀行「フロンティアAIによる脅威変化を踏まえた金融機関等の短期的な対応」（2026-05-22） | https://www.fsa.go.jp/news/r7/sonota/20260522-5/01.pdf · 英語版 https://www.boj.or.jp/en/finsys/release/data/frel260615a.pdf | 9 項目と、「影響 × 蓋然性」での順位づけ | 一次、読了 |
| 政府の Project YATA-Shield（2026-05-18）と、内閣官房の 10 月 9 日・11 月 5 日の注意喚起 | https://www.cyber.go.jp/pdf/press/20260518_AI_CS_Package.pdf · https://www.cyber.go.jp/pdf/press/taiou.pdf · https://www.cyber.go.jp/pdf/press/261105_taiou.pdf | 認証情報をソースに入れない、回数制限、データの最小化、バックアップの保護の根拠 | 一次、読了 |
| 米国 CISA の BOD 26-04（2026-06-10）と BOD 23-01 | https://www.cisa.gov/news-events/directives/bod-26-04-prioritizing-security-updates-based-risk | パッチ評価の 14 日と 60 日の線 | 指令の本文は一次で読了。期限の表は画像で、区分は二次の解説による |
| 韓国の金融業の事案についてのクラウドストライクの報告（2026-10-07） | https://www.crowdstrike.com/en-us/blog/unknown-threat-actor-uses-artex-to-target-south-korean-finance/ | 事案の道具が ARTEX、つまり Athena がすでにプロファイルを持つフレームワークだと確認 | 一次、読了 |
| Anthropic「Assessing Claude Mythos Preview's cybersecurity capabilities」（2026-04-07）と Glasswing の進捗報告（2026-05-22） | https://www.anthropic.com/research/mythos-preview · https://www.anthropic.com/news/glasswing-initial-update | 「修正が発見に追いつかない」という背景 | 一次、読了 |
| 3 つのコーディングエージェントの公式の導入ガイド | https://code.claude.com/docs/en/quickstart · https://learn.chatgpt.com/docs/codex/cli · https://dev.meta.ai/docs/quickstart | 導入ガイドのリンク | 2026-11-16 に一つずつ開いて確認 |

## 13. 2026-12-01 の調査：Microsoft Perception と防護プレイブック

防護プレイブックのための調査で、何を読み、何を読まず、何が外からは分からないかは、[THREAT-PLAYBOOKS.ja.md](THREAT-PLAYBOOKS.ja.md) の第 2 節と第 3 節に書いています。ここには、設計を決めた原文とデータだけを挙げます。今回も、攻撃データセット、エクスプロイトコード、ペイロード、ジェイルブレイクのコーパスは使っておらず、逆コンパイルも回避も一切していません。

| 資料 | アドレス | どこで使ったか | 確認 |
| --- | --- | --- | --- |
| Microsoft「Defending against ARTEX with Microsoft Perception」（2026-11-29） | https://www.microsoft.com/en-us/security/blog/2026/11/29/defending-against-artex-with-microsoft-perception/ | 四つの工程の順番、それぞれが答えること、二回の実演の出力の形 | 一次情報、読了。六つの図も確認 |
| Microsoft「What defenders need to know about ARTEX, the agentic AI framework threat actors abuse」（2026-11-25） | https://www.microsoft.com/en-us/security/blog/2026/11/25/what-defenders-need-to-know-artex-agentic-ai-framework-threat-actors-abuse/ | 二つの既定のユーザーエージェント、ホスト上の兆候、ハンティングのしきい値、欺瞞の手法：九本の下書きと戸口の根拠 | 一次情報、読了 |
| Microsoft Learn の agentic-security の節、およそ二十ページ | https://learn.microsoft.com/en-us/security/agentic-security/ | プレイブック、セッション、承認、四つのエージェントがそれぞれ明記している限界 | 一次情報、読了。読んでいないページはそのページの 2.1 に記載 |
| MITRE ATT&CK Enterprise 20.1（2026-11-05）の公開データ | https://github.com/mitre-attack/attack-stix-data · https://attack.mitre.org/ | 技術の表 66 項目の番号、名称、戦術 | 一次データ。利用条件に従って転載：© 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation. |
| Sigma のルール形式の仕様 | https://github.com/SigmaHQ/sigma-specification | 検出の下書きの書き方（ルールと相関ルール） | 一次情報 |
| craft-anything 0.6.1（クリーンルームモード） | https://github.com/storytold/craft-anything | 公開ページを開き、結論ごとに証拠の番号を記録。ライセンス：パッケージに MIT と Apache-2.0 の二つが同梱 | 本機のパッケージで確認。どのアカウントにもサインインしていない |

## 14. Athena 自身のライセンス

リポジトリには今のところ `LICENSE` ファイルがなく、`package.json` にも `license` フィールドがありません（GitHub のメタデータでもライセンスは空です。確認済み）。ライセンスがない場合、一般的な著作権のルールでは、ほかの人には使用、改変、再配布の権利が明示的には与えられていません。オープンソースにするなら、リポジトリの所有者がライセンスを一つ選ぶ必要があります。Athena を再配布するときは、第 7 節にある各依存パッケージのライセンス表示も、一緒に残す必要があります。
