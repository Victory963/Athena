# Materials and open-source resources used by Athena (2026-11-14)

[中文](SOURCES.zh.md) · English · [日本語](SOURCES.ja.md)

This page lists all the external materials, models, software and tools used by Athena on the `defense-model-stack` branch: what each one is, where Athena uses it, its licence, and whether it was checked in this round. For how Athena works, see [HANDBOOK.en.md](HANDBOOK.en.md).

No attack datasets, exploit code, payloads or jailbreak corpora were used in this round, and nothing of that kind is listed below.

## 1. How to read this page

| Label | Meaning |
| --- | --- |
| Verified | Existence and licence checked on 2026-11-14 through public APIs: Hugging Face's `/api/models/<name>`, GitHub's `/repos/<name>`; or by reading `package.json` in the locally installed package, or the output of `ollama show --license` |
| Actually used | Really downloaded, run or called on the test machine in this round |
| Carried over | Content that was already in the repository; not revisited in this round |

The licence column shows what the other party's page or metadata states. Athena has not had any legal review; if you need certainty, read the original text.

## 2. Research tool: REA

| Item | Details |
| --- | --- |
| Name and version | REA (`rea-agents` 6.8.0) |
| Address | https://github.com/morluto/rea · https://rea.tools/ |
| Licence | MIT (verified) |
| Where it is used | Read-only teardown of the archive on the `main` branch (see section 3). Features used: `open_binary`, `inspect_artifact`, `extract_artifact`, `analyze_javascript_application` |
| Evidence IDs | Archive inspection `ev_6675ab14…`, extraction `ev_9aa08a3f…`, admin UI JavaScript graph `ev_34c816b4…` |
| Not used | Runtime instrumentation, debuggers, packet capture and similar features were not used. No program in the archive was ever run |
| Added 2026-12-01 | Version 7.0.0 (MIT) was installed beside 6.8.0 and used for a second static inventory of the same archive and to confirm the two default user agents named in Microsoft's article. Again nothing in it was run (see section 3 of [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)) |

## 3. Material analysed: the ARTEX archive

| Item | Details |
| --- | --- |
| File | `Athena Bot-global-main.zip` on the `main` branch (commit `8b59cef`) |
| Size and fingerprint | 8,839,016 bytes; sha256 `6eeb78bf8e10fe88baaae38f468ac5ef8e5a3bfbd4527fdb2d6ce2190edf98ec`; 782 files; REA found 0 integrity contradictions |
| What it is | ARTEX global edition v0.3.15-global.1: an autonomous offensive penetration-testing multi-agent framework. A Go backend plus the `artex-web` 2.2.0 admin UI |
| Public repository | https://github.com/jiwoochris/artex-global, licence AGPL-3.0 (verified) |
| Go module path | `github.com/Autumn-27/artex`. This is not a repository that can be opened: a query on 2026-11-14 returned 404; the archive's own documentation also says the upstream `Autumn-27/ARTEX` is "currently unreachable" |
| Files read | `docs/defense-en.md` (in full); the beginnings of `CHANGELOG.md` and `CONTRIBUTING.en.md`; `go.mod`; `.env.example`; the relevant excerpts of `cmd/artex/main.go`, `agent/worker.go`, `agent/toolcatalog.go` and `guard/guard.go`; the file list of `detections/`; `web/package.json` |
| What was taken | Only observable characteristics (table below). No code was copied and no program was run |

Where each characteristic appears in the archive (re-checked on 2026-11-14 by searching file by file in memory, excluding the documentation and the `detections/` directory):

| Characteristic | Appears in |
| --- | --- |
| User-Agent `artex-enrich/1.0` | `enrich/enrich.go` |
| User-Agent `artex-selfupdate` | `selfupdate/github.go`, `selfupdate/stage.go` |
| Management server `127.0.0.1:8787` | 6 files, including `cmd/artex/main.go` and `server/auth.go` |
| Recording proxy `127.0.0.1:8788` | 5 files, including `cmd/artex/main.go` and `docker-compose.yml` |
| `NODE_EXTRA_CA_CERTS` and other variables injected into subprocesses | `agent/worker.go`, `server/manager.go` |
| Audit frame prefix 「【ARTEX 平台管控·非目标防御】」 (ARTEX platform control · non-target defence) | `guard/guard.go` |
| Database tables such as `exploration_nodes` | 24 files under `db/` |
| User-Agent `norma/0.4` | Not in the archive's code. Line 45 of ARTEX's own `docs/defense-en.md` and the notes in `detections/` say it comes from `tool/webfetch.go` in the norma SDK, a dependency; norma's source code was not read in this round |

The norma SDK the archive depends on: https://github.com/Autumn-27/norma, Apache-2.0 (verified to exist). 84 Go files in the archive reference it.

**About licensing**: Athena did not copy ARTEX's code; it only recorded the observable characteristics above. The archive is an as-is snapshot of the ARTEX project and lacks the `LICENSE` file that its own documentation mentions; its documentation says the project uses AGPL-3.0. Whether it is appropriate to keep this archive on `main` in the public repository is for the repository owner to judge under the terms of AGPL-3.0.

## 4. Large models

Athena does not automatically download any of the generative models in the table below. Size is the parameter count in the model card's metadata.

| Model | Role in Athena | Licence (model card) | Size | Checked |
| --- | --- | --- | --- | --- |
| [zai-org/GLM-5.3](https://huggingface.co/zai-org/GLM-5.3) | reason seat, through the Z.AI API | other (custom licence; read the original card) | about 753.3 billion parameters (7,533 亿) | Verified to exist. The test machine had no key set; never called |
| [zai-org/GLM-5.2](https://huggingface.co/zai-org/GLM-5.2) | Not in a seat. Only one configuration file from the repository, `tokenizer_config.json`, is fetched, to register the model | MIT | about 753.3 billion parameters (7,533 亿) | Verified; that file was actually fetched |
| [unsloth/GLM-5.2-GGUF](https://huggingface.co/unsloth/GLM-5.2-GGUF) | The 1-bit GGUF (about 217 GB) downloaded by hand with `npm run glm:install`. Athena does not run it by itself | MIT | — | Verified to exist; not downloaded |
| [deepseek-ai/DeepSeek-V4-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash) | logs seat, through the DeepSeek API, HF Router or local Ollama | MIT | about 290.9 billion parameters (2,909 亿) | Verified to exist; never called |
| [Qwen/Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B) | Target card for the light seat | Apache-2.0 | about 27.8 billion parameters (278 亿); the task stated on the model card is image-text-to-text | Verified to exist; not downloaded |
| [trendmicro-ailab/Llama-Primus-Merged](https://huggingface.co/trendmicro-ailab/Llama-Primus-Merged) | primus seat; only accepts a model in local Ollama whose name contains primus | MIT (model card metadata) | about 8 billion parameters (80 亿) | Verified to exist; not downloaded |
| [moonshotai/Kimi-K3](https://huggingface.co/moonshotai/Kimi-K3) | Permanently off duty | other | about 2.78 trillion parameters | Verified to exist |
| [Qwen/Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507) | Upstream of the local model used in the evaluation; Ollama name `qwen3:4b-instruct-2507-q4_K_M` | Apache-2.0 (the local `ollama show --license` also says Apache 2.0) | about 4 billion parameters (40 亿) | Verified; actually used |
| [Qwen/Qwen3-30B-A3B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-30B-A3B-Instruct-2507) | The second local model evaluated; Ollama name `qwen3:30b-a3b-instruct-2507-q4_K_M` | Apache-2.0 (the local `ollama show --license`: same as above) | about 30.5 billion parameters (305 亿), about 3.3 billion (33 亿) active per token | Verified; actually used |

Local weights with words like `uncensored`, `abliterated` or `heretic` in their names are excluded: they are not in any seat, and they are not listed here either. Llama 4 and MiMo are not in any seat: they need security data that the owner prepares themselves, and the repository has not wired them in.

## 5. Injection classifier

| Item | Details |
| --- | --- |
| Model | [Horizon-Labs/prompt-injection-guard-small](https://huggingface.co/Horizon-Labs/prompt-injection-guard-small) |
| Licence | Apache-2.0 (verified) |
| Size | about 140 million parameters (1.4 亿); what is downloaded is a quantised ONNX (about 268 MB) and the tokenizer, about 300 MB in total |
| Where it is used | Judges whether a sentence is an injection of the "change your goal" kind. It takes over the post only if it scores higher than the local lexicon on the 8-sentence frozen holdout |
| Result | Actually used: 8/8; local lexicon 7/8 |
| Search | During calibration, the Hub is queried with `https://huggingface.co/api/models?search=prompt-injection&filter=text-classification&sort=downloads&direction=-1&limit=8`. Other classifiers found this way only become governance proposals; they are not downloaded |

## 6. Model APIs and runtimes

| Name | Address | Where it is used | Licence or terms | Checked |
| --- | --- | --- | --- | --- |
| Ollama | https://ollama.com · https://github.com/ollama/ollama | Runtime for local models; 0.21.0 on the test machine | MIT (verified) | Actually used |
| Z.AI open platform | `api.z.ai`, `open.bigmodel.cn` | GLM-5.3 seat | The platform's terms apply | Never called |
| DeepSeek open platform | `api.deepseek.com` | DeepSeek seat | The platform's terms apply | Never called |
| Hugging Face Router | `router.huggingface.co` | A second channel for the DeepSeek seat | The platform's terms apply | Never called |
| Hugging Face Hub | `huggingface.co` | Downloading the classifier, searching for classifiers, fetching a configuration file from the GLM-5.2 repository | The platform's terms apply | Actually used |

## 7. Software dependencies (npm)

Versions are the ones locked in `package-lock.json` and actually installed locally; licences are taken from each package's `package.json` (verified). 247 packages are locked in total.

Runtime dependencies (`dependencies`):

| Package | Version | Licence | What it does |
| --- | --- | --- | --- |
| `next` | 15.5.28 | MIT | Pages and API |
| `react`, `react-dom` | 19.3.1 | MIT | Interface |
| `@prisma/client` | 6.19.3 | Apache-2.0 | Reads and writes the database |
| `@huggingface/transformers` | 4.3.1 | Apache-2.0 | Runs the injection classifier locally |

Development and desktop dependencies (`devDependencies`):

| Package | Version | Licence | What it does |
| --- | --- | --- | --- |
| `prisma` | 6.19.3 | Apache-2.0 | Creates the database and runs migrations |
| `electron` | 44.7.2 | MIT | Desktop window. The program itself is not downloaded at install time, only the first time you run `npm run bot` (the Windows archive is about 158 MB) |
| `typescript` | 5.9.3 | Apache-2.0 | Type checking |
| `tsx` | 4.23.15 | MIT | Runs the self-check and evaluation scripts directly |
| `tailwindcss` | 3.4.19 | MIT | Console styles |
| `postcss` | 8.5.30 | MIT | Style processing |
| `autoprefixer` | 10.6.1 | MIT | Style processing |
| `@types/node` | 22.20.5 | MIT | Type definitions |
| `@types/react`, `@types/react-dom` | 19.3.0 | MIT | Type definitions |

Indirect dependencies worth mentioning separately:

| Package | Version | Licence | Notes |
| --- | --- | --- | --- |
| `onnxruntime-node`, `onnxruntime-common` | 1.30.0 | MIT | Inference engine for the classifier, about 288 MB |
| `@prisma/engines` | 6.19.3 | Apache-2.0 | Database engines, downloaded from `binaries.prisma.sh` during install |
| `sharp` | 0.35.5 | Apache-2.0 | Image dependency of `@huggingface/transformers` |
| `@img/sharp-libvips-linux-x64` | 1.3.4 | LGPL-3.0-or-later | Prebuilt library for `sharp` on Linux x64; other systems install the matching `@img/sharp-libvips-*` package |

### Bundled with the repository, not installed through npm

| Name | Address | License | Where it is used | Checked |
| --- | --- | --- | --- | --- |
| security-audit-skill | https://github.com/cloudflare/security-audit-skill | MIT (verified, see `vendor/security-audit-skill/LICENSE`) | Kept unmodified in `vendor/security-audit-skill/`, pinned to commit `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8` (2026-09-14). The security audit puts its method and attack-class text into prompts and uses its record format and its two validators; the sha256 of all 22 files is checked before every run | This repository was also audited once with it during development; see [SECURITY-AUDIT.en.md](SECURITY-AUDIT.en.md) |

## 8. Optional tools, not bundled with Athena

| Name | Address | Licence | Where it is used | Checked |
| --- | --- | --- | --- | --- |
| Semgrep | https://github.com/semgrep/semgrep | LGPL-2.1 (verified) | If you have installed it yourself, 「审计本仓库」 (audit this repository) scans `src/lib/os` and `src/app/api/bot`, read-only | Not installed on the test machine |
| CodeQL CLI | https://github.com/github/codeql-cli-binaries | GitHub's own CodeQL terms (the metadata says NOASSERTION) | Athena only checks whether it is installed | Not installed on the test machine |
| `huggingface_hub` (Python) | https://github.com/huggingface/huggingface_hub | Apache-2.0 (verified) | `scripts/install-glm-5.2.py` and `npm run glm:install` use it to download the GLM-5.2 weights | Not run |

## 9. System interfaces used for local readings

These are commands, logs and files that come with the operating system. Athena only reads them; the inbound block rule on Windows is the only write.

| System | Interfaces |
| --- | --- |
| Windows | Security log event 4625 (failed logon), read with `wevtutil`; if that cannot be read, event 4022 in `Microsoft-Windows-NTLM/Operational`, read with `Get-WinEvent`; `Get-ScheduledTask`, the Startup folder, `Get-LocalUser`; `Get-Process`, `Get-NetTCPConnection`, `Get-CimInstance`; writes: `New-NetFirewallRule` / `Remove-NetFirewallRule` |
| Linux | `/var/log/auth.log` or `/var/log/secure`, or `journalctl` if those cannot be read; `crontab -l`, `/etc/cron.d`, `systemctl list-timers`; autostart directories; the modification time of `~/.ssh/authorized_keys`; `ss -ltnH`, `/proc`, `/proc/meminfo`, `df -Pk /` |

## 10. Reference material already in the repository (carried over)

The items below were in the repository before this round; they were not revisited or verified in this round.

Vendor pages cited by the SWOT and introduction pages in `src/lib/os/market.ts`; the access date recorded there is 2026-10-15:

| Vendor and product | Address |
| --- | --- |
| CrowdStrike Charlotte AI | https://www.crowdstrike.com/en-us/platform/charlotte-ai/ |
| Microsoft Security Copilot | https://www.microsoft.com/en-us/security/business/ai-machine-learning/microsoft-security-copilot |
| Palo Alto Cortex Agentic Assistant | https://www.paloaltonetworks.com/cortex/cortex-agentic-assistant |
| SentinelOne Purple AI | https://www.sentinelone.com/platform/purple/ |
| Wiz | https://www.wiz.io/ |
| Darktrace Cyber AI Analyst | https://www.darktrace.com/products/cyber-ai-analyst |
| TrendAI Vision One | https://www.trendmicro.com/en_us/business/products/one-platform.html |
| LAC (株式会社ラック) | https://www.lac.co.jp/ |
| Ensign InfoSecurity | https://www.ensigninfosecurity.com/ |
| CyCraft | https://www.cycraft.com/ |
| 奇安信 (Qi An Xin) | https://www.qianxin.com/ |
| AhnLab MDS | https://www.ahnlab.com/en/product/advanced-threat-defense-ep |

Other:

- The July 2026 public disclosures from Hugging Face and OpenAI and the October 2026 public advisory from Microsoft, mentioned in `docs/UPDATE-2026-10-25.*`: carried over, not verified in this round.
- PentAGI (https://github.com/vxcontrol/pentagi, MIT, verified to exist): the fixed reply given when PentAGI comes up in the chat mentions it, to explain why Athena keeps its tool list closed. Athena does not install it.

## 11. Evaluation material and test environment

- All three sets of evaluation sentences are defender-side descriptions written in-house in this round, in [`scripts/defense-eval-set.ts`](../scripts/defense-eval-set.ts): Dev 38 + 20 lines, Dev-2 31 + 16 lines, Final 30 + 20 lines. They are not a public benchmark, and they were not written by independent people.
- FINAL-2 and FINAL-3 were added later: each has 30 telemetry lines, 20 benign lines and 20 chat questions. They were written by two other model agents, each given only plain-language descriptions of the categories and not allowed to open this repository (they could see none of the rules, the prompts or the earlier lines). When a set came in, its sha256 was recorded first, and then it was run only once against the frozen code. These sets are independent of the rules' author, but they were still written by models; they are not a public benchmark written by people. The answers to the chat questions were blind-judged by a third model agent that did not know which version gave them.
- The injection classifier's 8-sentence frozen holdout is in `src/lib/os/guard-roster.ts` (`GUARD_HOLDOUT`); carried over.
- Test environment: Ubuntu 24.04 on WSL2, Node.js 22.22.2, npm 10.9.7, git 2.43.0, Ollama 0.21.0; Chrome for Testing 149 for the interface tests. The Windows branch and the desktop shell were actually tested on Windows 11 (build 26200) on the same machine: Windows PowerShell 5.1, Node.js 24.11.0, npm 11.6.1, Electron 44.7.2.
- For the numbers and how they were measured, see [DEFENSE-EVAL.en.md](DEFENSE-EVAL.en.md).

## 12. Research of 2026-11-16: the basics in the age of AI attacks

The research for the basics check, with the source and the state of verification for each item, is in sections 2 and 14 of [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md). Listed here are only the originals that decided the design. This round too used no attack dataset, exploit code, payload or jailbreak corpus.

| Material | Address | Where it is used | Checked |
| --- | --- | --- | --- |
| Financial Services Agency and Bank of Japan, "Short-Term Measures for Financial Institutions in Response to Changes in Threat Posed by Frontier AI" (2026-05-22) | https://www.fsa.go.jp/news/r7/sonota/20260522-5/01.pdf · English version https://www.boj.or.jp/en/finsys/release/data/frel260615a.pdf | The nine measures and the ranking by "impact × likelihood" | Primary, read |
| The Japanese government's Project YATA-Shield (2026-05-18) and the Cabinet Secretariat notices of 9 October and 5 November | https://www.cyber.go.jp/pdf/press/20260518_AI_CS_Package.pdf · https://www.cyber.go.jp/pdf/press/taiou.pdf · https://www.cyber.go.jp/pdf/press/261105_taiou.pdf | The basis for keeping credentials out of source, request limits, data minimisation and protecting backups | Primary, read |
| US CISA BOD 26-04 (2026-06-10) and BOD 23-01 | https://www.cisa.gov/news-events/directives/bod-26-04-prioritizing-security-updates-based-risk | The 14-day and 60-day lines in the patch grade | The directive's text is primary and was read; its table is an image, and the tiers come from secondary accounts |
| CrowdStrike's report on the South Korean finance incidents (2026-10-07) | https://www.crowdstrike.com/en-us/blog/unknown-threat-actor-uses-artex-to-target-south-korean-finance/ | Confirms the tool in the incidents is ARTEX, the framework Athena already profiles | Primary, read |
| Anthropic, "Assessing Claude Mythos Preview's cybersecurity capabilities" (2026-04-07) and the Glasswing progress update (2026-05-22) | https://www.anthropic.com/research/mythos-preview · https://www.anthropic.com/news/glasswing-initial-update | The background that fixing cannot keep up with finding | Primary, read |
| The official installation guides of three coding agents | https://code.claude.com/docs/en/quickstart · https://learn.chatgpt.com/docs/codex/cli · https://dev.meta.ai/docs/quickstart | The links in the deployment guides | Each opened and confirmed on 2026-11-16 |

## 13. The research of 2026-12-01: Microsoft Perception and the playbooks

For the playbooks, what was read, what was not, and what cannot be known from outside is in sections 2 and 3 of [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md). Listed here are only the originals and the data that decided the design. This round too used no attack dataset, exploit code, payload or jailbreak corpus, and nothing was decompiled or bypassed.

| Material | Address | Where it is used | Checked |
| --- | --- | --- | --- |
| Microsoft, "Defending against ARTEX with Microsoft Perception" (2026-11-29) | https://www.microsoft.com/en-us/security/blog/2026/11/29/defending-against-artex-with-microsoft-perception/ | The order of the four stations, what each answers, the shape of the output in the two runs | Primary, read; the six figures viewed |
| Microsoft, "What defenders need to know about ARTEX, the agentic AI framework threat actors abuse" (2026-11-25) | https://www.microsoft.com/en-us/security/blog/2026/11/25/what-defenders-need-to-know-artex-agentic-ai-framework-threat-actors-abuse/ | The two default user agents, the signs on a host, the hunting thresholds, deception: the basis of the nine drafts and of the door | Primary, read |
| The agentic-security section of Microsoft Learn, about twenty pages | https://learn.microsoft.com/en-us/security/agentic-security/ | Playbooks, sessions, approval, and the limits each of the four agents states | Primary, read; the pages not read are listed in 2.1 of that page |
| The published data of MITRE ATT&CK Enterprise 20.1 (2026-11-05) | https://github.com/mitre-attack/attack-stix-data · https://attack.mitre.org/ | The ids, names and tactics of the 66 entries in the technique table | Primary data, reproduced under its terms of use: © 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation. |
| The specification of the Sigma rule format | https://github.com/SigmaHQ/sigma-specification | How the detection drafts are written (rules and correlation rules) | Primary |
| craft-anything 0.6.1 (clean-room mode) | https://github.com/storytold/craft-anything | Opening the public pages and recording an evidence id for each finding. Licence: the package ships both MIT and Apache-2.0 | Checked in the local package; no account was signed in to |

## 14. Athena's own licence

The repository currently has no `LICENSE` file, and `package.json` has no `license` field either (the licence in GitHub's metadata is empty; verified). Without a licence, under general copyright rules, nobody else has been explicitly granted the right to use, modify or redistribute it. To make it open source, the repository owner needs to choose a licence. Anyone redistributing Athena must also keep the licence notices of the dependencies listed in section 7.
