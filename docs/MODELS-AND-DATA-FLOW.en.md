# Athena's large models, communication and data flow (2026-11-14)

[中文](MODELS-AND-DATA-FLOW.zh.md) · English · [日本語](MODELS-AND-DATA-FLOW.ja.md)

This page answers four questions: which large models can be used; how the parts talk to each other; how analysis works when no large model is available (offline, no key, or held by the breaker); and which data leaves this computer and which stays on it. For how Athena works, see [HANDBOOK.en.md](HANDBOOK.en.md).

## 1. Large models you can use

### 1.1 Five seats

The model stack has five fixed seats (`STACK_SEATS` in `model-stack.ts`). Seats do not multiply on their own, and no weights are ever downloaded automatically.

| Seat | Lane | How it connects | When it is "on duty" | When it is not connected |
| --- | --- | --- | --- | --- |
| Zhipu GLM-5.3 | reason | Z.AI's Chat Completions API; or a local server that has been confirmed to really serve a GLM model (`GLM_LOCAL_URL`, default `http://127.0.0.1:8080`) | `.env` contains `ZAI_API_KEY` (or `ZHIPU_API_KEY`, `GLM_API_KEY`) | Falls back to another seat that is on duty |
| DeepSeek V4 Flash | logs | `DEEPSEEK_API_KEY` uses DeepSeek's official API; or a model in local Ollama whose name contains `deepseek`; or `HF_TOKEN` uses the Hugging Face Router | Any one of the three | Falls back to GLM or the local Qwen |
| Qwen3.8-27B | light | A model in local Ollama whose name contains `qwen3` | Ollama has such a model | This seat stays empty |
| Llama-Primus | primus | A model in local Ollama whose name contains `primus` | Ollama has such a model | Falls back to another seat |
| Kimi K3 | reason | Not wired up | Never on duty | — |

Notes:

- "Qwen3.8-27B" is the target card. When the Qwen3 installed on this computer is a different one (for example `qwen3:4b`), the interface honestly shows 「Qwen3 本机轻量」 (Qwen3 local light) and states that it is not the 27B target card.
- Local models whose names contain `uncensored`, `abliterated`, `heretic`, `unrestricted`, `jailbreak` or `nsfw`, or contain `mythos` / `fable` immediately followed by `trace` (at most one character in between, for example `mythos-trace`), are put on an exclusion list and are never chosen to answer. The machine that was tested has two such models; one of them would otherwise have matched the Qwen3 lane and was correctly skipped.
- When one seat has several local candidates, the one with the longest name is taken by default. That is usually a specific version with a quantization suffix, but it can also be the largest one: the test machine has both the 4B and the 30B, and the 30B is chosen by default. To choose which model the light seat uses, write `ATHENA_LIGHT_MODEL=<the full name shown by ollama list>` in `.env`. Only a model that really exists in Ollama, has qwen3 in its name and is not uncensored weights is accepted; otherwise the default choice applies as before.
- Say 「模型架构」 (model architecture) in the chat, and Athena lists the real state of every seat on this computer.

### 1.2 Lanes: which seat a line goes to

`pickLane` only looks at defender-side words:

| Appears in the line | Lane |
| --- | --- |
| 日志 (logs), SIEM, 威胁情报 (threat intelligence), 钓鱼分诊 (phishing triage), 告警堆积 (alert backlog), 长上下文 (long context) | logs |
| primus, 安全问答 (security Q&A), 恶意软件家族 (malware family), ctf 题解以外的概念 (concepts other than CTF write-ups) | primus |
| 轻量 (light), 本机小模型 (small local model), qwen3 | light |
| Anything else | reason |

The actual order for choosing a seat (`askDefender`):

1. Find a seat on this lane that is on duty; if there is none, point to GLM first.
2. If the lane is reason, or the seat pointed to is GLM: ask GLM. If it answers, use that.
3. If the seat pointed to uses the DeepSeek API: ask it.
4. If the seat pointed to uses the HF Router: ask it.
5. If the seat pointed to is in local Ollama: ask it.
6. If the lane is not reason: ask GLM once more.
7. Finally, ask the local Qwen light seat.
8. If none of them answers: say honestly 「模型栈现在没有在岗的席位」 (the model stack has no seat on duty right now).

During the ten minutes in which the breaker holds outbound model calls, steps 2, 3, 4 and 6 are skipped; local seats answer as usual.

### 1.3 Models are used in three places, each with different permissions

| Use | Which seat | What the model can decide |
| --- | --- | --- |
| Answering small talk | The order above; may be a hosted seat | Only what to say; the reply first passes `vetReply`, then `groundReply` sentence by sentence, and made-up specific facts are removed |
| Proposing a reading for a statement the rules did not recognise | **Local Ollama seats only** (`askLocalSeat`) | It can only choose from eleven fixed categories; its evidence must be words from your own line; you still have to answer 「确认」 (confirm) |
| Injection check | A local text classifier, not a generative model | It only outputs "normal" or "injection" |
| Security-audit hunting and verification | **Local Ollama seats only** (`/api/chat` directly, JSON only) | It can cite only files and lines from the source excerpts it was shown, and every quote must match the source; its conclusions can only be needs_validation or rejected, and leads become governance proposals for a person to decide (see [SECURITY-AUDIT.en.md](SECURITY-AUDIT.en.md)) |
| The basics check, request limits, canary files, ledger backup | **No model** | Deterministic code throughout; it works the same offline and with no model (see [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md)) |

A model never decides a cut. When no model is available, defensive decisions go on as usual (see section 3).

### 1.4 The injection classifier

- Model: `Horizon-Labs/prompt-injection-guard-small`, text classification, about 140 million parameters, Apache-2.0. What is downloaded is a quantized ONNX file (about 268 MB) plus the tokenizer, about 300 MB in total. It runs on the CPU through `@huggingface/transformers` and `onnxruntime-node`.
- It is downloaded to `.cache/hf/` on the first calibration and loaded locally after that.
- It goes on duty only if it scores higher than the local lexicon on a frozen holdout of eight lines. Measured: 8/8 against 7/8.
- Other classifiers found by searching the Hub only become governance proposals; they are not downloaded.

### 1.5 How to add a model

- **Local model**: install [Ollama](https://ollama.com) and pull a model whose name contains `qwen3`. Recommended: `ollama pull qwen3:4b-instruct-2507-q4_K_M` (about 2.5 GB; it is the one the evaluation used). Reopen the page, and the second status line shows it on duty. No configuration needs to change.
- **A larger local model**: `qwen3:30b-a3b-instruct-2507-q4_K_M` is about 18 GB, and when it runs it must fit entirely in memory or video memory. On the same set of evaluation lines it gets 1 more right than the 4B (28/30 against 27/30), but it is several times slower, and its first load after idling takes over 20 seconds. If you have both installed, choose one with `ATHENA_LIGHT_MODEL`.
- **Zhipu GLM-5.3**: add the line `ZAI_API_KEY=your-key` to `.env` and restart the server.
- **DeepSeek**: add `DEEPSEEK_API_KEY=your-key` to `.env`; the model name can be changed with `DEEPSEEK_MODEL`, default `deepseek-chat`.
- Keys go only in `.env`. `.env` is excluded by `.gitignore`; do not commit it.

## 2. How communication works

```mermaid
flowchart LR
  page["Page<br/>browser or Electron window"]
  main["Electron main process"]
  server["Next.js server<br/>127.0.0.1:port"]
  db[("SQLite file")]
  ollama["Local Ollama<br/>127.0.0.1:11434"]
  zai["Z.AI API"]
  ds["DeepSeek API"]
  hfr["HF Router"]
  hub["Hugging Face Hub"]
  os["Operating system"]

  page -- "HTTP JSON, loopback" --> server
  main -- "IPC: choose a screen, hide the window" --- page
  main -- "GET /api/status to check identity" --> server
  server -- "Prisma, same process" --> db
  server -- "HTTP, loopback" --> ollama
  server -. "HTTPS, sent only with a key" .-> zai
  server -. "HTTPS, sent only with a key" .-> ds
  server -. "HTTPS, sent only with a token" .-> hfr
  server -. "HTTPS, download the classifier, list models" .-> hub
  server -- "read-only commands and files" --> os
```

Solid lines are present on every run. Dashed lines are optional outbound connections that happen only when their condition is met.

### 2.1 Between the page and the server

The page talks only to the Next.js server on this computer: the protocol is HTTP, the content is JSON, and the address is the loopback address. The page loads no external scripts, fonts or images.

| Sender | Request | When | Page-side timeout |
| --- | --- | --- | --- |
| Chat page | `POST /api/bot`, `{message, consent}` | Each time you send a line | 45 seconds |
| Chat page | `POST /api/bot`, `{watch: true}` | Once 1.2 seconds after opening, then every 20 seconds; stops while the page is not visible | 15 seconds |
| Chat page | `POST /api/bot`, `{message: "校准分类器", consent: false, quiet: true}` ("calibrate the classifier") | Once 0.8 seconds after opening, then every 10 minutes; stops while the kill switch is pressed | — |
| Console | Form submission (a Next server action) | Clicking a button: tick, kill switch, run a round, roll back, approve, reject | — |
| Console | `POST /api/tick` | Every 4 seconds after 「连续节拍」 (continuous tick) is turned on | — |
| Architecture page | `POST /api/signals`, `{shape}` | Clicking one of the three shape buttons; classifies only, executes nothing | — |
| Audit page | `GET /api/audit/export` | Clicking 「导出演示 JSON」 (export demo JSON) | — |

Every request passes the request guard first (see section 4.10 of the handbook).

### 2.2 Inside the desktop shell

There are only three IPC channels between the Electron main process and the page. `preload.cjs` exposes them as `window.athenaApp`:

| Channel | Direction | Purpose |
| --- | --- | --- |
| `athena-screens` | page → main process → page | Lists the screens and windows that can be shared; returns only their IDs and names |
| `athena-choose-screen` | page → main process | Remembers the one you chose |
| `athena-close` | page → main process | Hides the window to the tray |

On start, the main process first sends one request to `GET /api/status` to confirm that what runs on the port really is Athena. If it is, the main process uses it directly; if the port is free, it starts the server itself; if another program is on the port, it shows a page of explanation instead of loading that program into its own window. For the page, `contextIsolation` is on, `nodeIntegration` is off and `sandbox` is on, and every new window is refused.

### 2.3 Between the server and the database

Through Prisma, the server reads and writes the SQLite file `prisma/dev.db` in the same directory. There is no database server and no network connection.

### 2.4 Between the server and the models

| Target | Address | Content | Timeout |
| --- | --- | --- | --- |
| Local Ollama, listing the models | `GET http://127.0.0.1:11434/api/tags` | No request body | 2.5 seconds; the result is cached for 30 seconds |
| Local Ollama, chat | `POST http://127.0.0.1:11434/v1/chat/completions` | System prompt, readings line, your words | Small talk 40 seconds; proposing a reading 35 seconds |
| Local Ollama, security audit | `POST http://127.0.0.1:11434/api/chat`, `format: json`, temperature 0, context 16,384 | The skill's text, the architecture summary, excerpts of this repository's source | 240 seconds per request |
| Z.AI | Tries `chat/completions` on `api.z.ai/api/paas/v4`, `api.z.ai/api/coding/paas/v4` and `open.bigmodel.cn/api/paas/v4`, in that order | Same as above, with `Authorization: Bearer` | 40 seconds each |
| Local GLM server (optional) | `/v1/models` on `GLM_LOCAL_URL`; `/v1/chat/completions` is sent only after it is confirmed to list a GLM model | Same as above | 2.5 seconds and 20 seconds |
| DeepSeek | `POST https://api.deepseek.com/v1/chat/completions` | Same as above | 40 seconds |
| HF Router | `POST https://router.huggingface.co/v1/chat/completions` | Same as above | 40 seconds |
| Hugging Face Hub | Classifier files; `/api/models?search=prompt-injection…`; the `tokenizer_config.json` of GLM-5.2 | Contains none of your content | Query 8 seconds; card 15 seconds |

All chat requests use the same parameters: `temperature` 0.2, `max_tokens` 1024 (0 and 160 when proposing a reading).

### 2.5 Between the server and the operating system

Everything is read-only, except for that one firewall rule on Windows.

| System | What is read | How it is read |
| --- | --- | --- |
| Windows | Failed logons in the last minute | `wevtutil` reads event 4625 from the Security log; if that cannot be read, event 4022 from the NTLM operational log |
| Windows | Scheduled tasks, the Startup folder, local accounts | `Get-ScheduledTask`, the file list of the Startup folder, `Get-LocalUser` |
| Windows | Process count, listening ports, memory, the C: drive | `Get-Process`, `Get-NetTCPConnection`, `Get-CimInstance` |
| Windows | **Write**: block one public source | `New-NetFirewallRule`, then `Remove-NetFirewallRule` after 30 minutes; writing only succeeds when Athena runs as administrator |
| Linux | Failed logons, credential changes | Reads the tail of `/var/log/auth.log` (or `/var/log/secure`); if that cannot be read, uses `journalctl` |
| Linux | Scheduled tasks | `crontab -l`, the file names in `/etc/cron.d`, `systemctl list-timers` |
| Linux | Autostart entries, authorized public keys | File names and change times in three directories; the modification time of `~/.ssh/authorized_keys` |
| Linux | Process count, listening ports, memory, root partition | `/proc`, `ss -ltnH`, `/proc/meminfo`, `df -Pk /` |
| Both | Whether Semgrep or CodeQL is installed | `semgrep --version`, `codeql --version` |
| Both (only when you say 「体检」, ask about the ports item, or run `npm run basics`) | Listening ports and the name of each owning process | Linux: `ss -ltnp`, `ss -lunp`; Windows: `Get-NetTCPConnection`, `Get-NetUDPEndpoint`, `Get-Process`. Process names only, never command lines |
| Both (same) | Patch state | Debian/Ubuntu: `apt list --upgradable` (reads the local cache, no network), `/var/log/dpkg.log`; Windows: `Get-HotFix`, the update agent's local cache, one registry key |
| Both (same) | Remote-login settings | The SSH `sshd_config`; one registry value of Windows Remote Desktop |
| Both (every watch reading) | Athena's own canary files | Reads each file, computes its sha256 and compares it with the one recorded at planting |

The original log text is discarded as soon as it has been matched; only counts, source addresses and account names are kept. For each crontab command, only the program name and a fingerprint are kept; the command line itself is neither kept nor shown.

## 3. How analysis works when no large model is available

The conclusion first: **defensive decisions never depend on a large model**. Recognising what is happening, choosing the action, evaluating, making the cut and recording it in the ledger are all deterministic code. A large model does only two extra things: it proposes a reading for a statement the rules did not recognise, and it answers small talk. So when there is no model, only these two are lost.

### 3.1 What keeps working without a model

| Capability | What it relies on |
| --- | --- |
| Refusing offensive requests | The rules in `dot-mind.ts` |
| Recognising telemetry and making the cut | The two-cue rules in `triage.ts`, plus the ARTEX fingerprints |
| Routine work only gets a question | The routine check in `triage.ts` |
| Scope expansion stops at the gate | The engine and the constitution |
| Answering truthfully about the current state | Readings and the ledger, without going through a model |
| Local breaker | Local readings plus `decideBreaker`, a pure function |
| Looking at this computer | Local readings |
| Evaluation, promotion, rollback, kill switch, governance, audit | The engine and SQLite |
| Injection check | The local lexicon; the classifier is loaded locally if it has already been downloaded |
| ARTEX adversary profile | Read-only material written into the code |
| The four stations of the playbooks, and the decoys and counting at the door | Deterministic code that calls no model (see [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)) |

### 3.2 Situations

| Situation | What happens |
| --- | --- |
| No network, an Ollama model on this computer | Almost the same as usual. The local seat both answers small talk and proposes readings for statements. If the classifier has been downloaded before, it stays in use. |
| No network and no model on this computer | Telemetry the rules recognise still gets a cut as usual. A statement the rules do not recognise gets no reading and is treated as small talk, and small talk answers truthfully 「模型栈现在没有在岗的席位……说你看到的现象，规则照样会处理」 (the model stack has no seat on duty right now… describe what you are seeing, and the rules will still handle it). |
| Network, no keys at all, a model on this computer | Everything is done by the local seat; not a single line leaves this computer. |
| The local model was unloaded after idling and has to load again the first time | What the rules recognise still gets a cut as usual. A line the rules do not recognise waits up to 35 seconds; if no answer comes in time, the reply is 「本机模型还在加载，这一句没来得及读……」 (the local model is still loading; there was no time to read this line…). Just say it again. |
| A hosted API times out or returns an error | Falls back down the order in 1.2, ending at the local seat. |
| The breaker is holding outbound model calls | Hosted seats are not asked for ten minutes; the local seat works as usual. |
| The classifier download fails | The local lexicon stays on duty, and the calibration result states that loading failed. |
| The model answered "all clear, safe, stable" | The reply is discarded and replaced by readings. |
| The model refuses to answer, or its reply contains offensive content | The reply is discarded and replaced by a note: the model did not take this line; if you are describing something you are seeing, say it directly. |

The case of no network with a model on this computer is written from the code paths; "fully unplugging the network cable" was not tested separately.

### 3.3 How the rules "analyse" without a model

1. The refusal gate comes first.
2. Check whether the line is only asking a question. If it is, nothing is executed.
3. Try the two-cue rules one by one: each rule requires **all** of its cue groups to match, for example 「邮箱 / 邮件」 (mailbox / mail) plus 「转发 / 收件规则」 (forward / inbox rule). The first rule that matches fixes the policy shape and the module.
4. Check whether the line reads like routine work. If it does, Athena only asks.
5. The module decides the action, and `reviewCall` confirms that it is among the fifteen actions.
6. The engine evaluates it against the frozen holdout and the budgets. If it passes, it is recorded as a version of an antibody; if it does not, the reason is written down.

The rules' weakness must be stated plainly too: they only recognise the phrasings that were thought of when the rules were written. On a set of phrasings they had not seen, the rules alone recognised only 2 of 30 lines; with the local 4B model proposing readings it was 25 (re-tested after the routing was fixed: 4B 27, 30B 28; these two runs are not clean measurements). On two new sets written by independent authors, before the fixes (FINAL-2) it was 4B 18 and 30B 20; after the fixes (FINAL-3) it was 4B 26 and 30B 27, each run only once after the freeze. In every one of those runs, on both new sets and with both models, the rules alone handled 10 lines and the rest relied on the model. So if you want it to be useful offline too, install a model on this computer.

## 4. Which data leaves this computer

| Destination | When | What is sent | What is never sent |
| --- | --- | --- | --- |
| Hosted model APIs (Z.AI, DeepSeek, HF Router) | You have configured the matching key; the breaker is not holding; and the line takes the "small talk" path | A fixed system prompt; one readings line (kill switch state, fitness, number of pending governance items, the name of the injection guard on duty, a few **counts** from the breaker, and three "no reading" items); the first 400 characters of your line | Files, raw log text, host names, source addresses, account names, the audit ledger, chat history |
| Hugging Face Hub | The weights are downloaded the first time the classifier is calibrated; the model list is queried once on every calibration that actually runs; one configuration file from the GLM-5.2 repository, `tokenizer_config.json`, is fetched once, the first time the page is opened or Zhipu GLM is asked about | File download requests and one fixed search query | Any of your content |
| Semgrep's rule registry | You have installed Semgrep and said 「审计本仓库」 (audit this repository) | Up to Semgrep itself; Athena passes it only a ruleset name and two source directories | — |

One point needs care: **which lines count as "small talk"**. Lines that are refused, that the rules recognise, that ask about the current state, or that the local model has already given a reading for are never sent to a hosted API. But if the rules do not recognise a line and the local model gives no reading for it (or there is no local model), it goes to the seat on duty as small talk — and if you have configured a hosted key, that means it is sent to the hosted API. If you do not want any line to leave this computer, do not configure hosted keys; use only local Ollama.

Athena itself has no analytics or reporting code. When `npm run dev` or the desktop shell starts the server, both turn off Next.js's anonymous usage statistics (`NEXT_TELEMETRY_DISABLED=1`), unless you set it to a different value yourself. Semgrep's own usage-statistics settings are not managed by Athena, and this page has not verified them.

## 5. Which data stays on this computer

| Location | Contents | How to clear it |
| --- | --- | --- |
| `prisma/dev.db` | Demo tenants, the state of the twenty-two modules, readings, antibodies, governance proposals, the audit ledger. The audit holds what you said (at most 240 characters per line; small talk and refused lines are not recorded), the evidence for the model's readings, and the categories and counts of breaker hits | Stop the server, delete this file, then run `npm run setup` |
| `.cache/athena-guard.json` | The injection guard on duty and the scores of the latest calibration | Just delete it; the next calibration rebuilds it |
| `.cache/hf/` | Classifier weights | Just delete it; the next calibration downloads them again |
| `.cache/glm-5.2/` | One configuration file from the GLM-5.2 repository and a short note; also the weights, if you ran `npm run glm:install` by hand | Just delete it |
| `.cache/security-audit/<repository name>/run-N/` | The coverage ledger, structured records and reports of each security-audit run | Delete it; the console's 「安全审计」 (security audit) page then shows nothing |
| Five additions to the state folder | `canary.json` and `canary/` (the canary files and their record), `watch-beats.json` (watch readings per hour), `patch-pending.json` (since when each update has waited), `unseen-notices.json` (what the watch found and no page has shown yet; kind, time and name only) | Delete the watch counts, the waiting start and the waiting findings; the next reading rebuilds them. To start the canary files over, run `npm run basics -- canary reset`: deleting only the record and leaving the canary files is taken as a trip |
| `door-watch.json` in the state folder | The door's record: requests and decoy requests for each of the last fourteen days, the count and last time of each of the four signs (and whether the door answered then or only counted), and the fake credential of this installation. No path, address or user agent a caller sent | Delete it; the next start makes a new fake credential |
| The folder `ATHENA_BACKUP_DIR` points to | Snapshots of the ledger with their manifests. Without a passphrase they are not encrypted and contain what you said to Athena | Yours to manage; Athena removes only its own oldest snapshots |
| State directory: `%LOCALAPPDATA%\athena\` on Windows, `~/.local/state/athena/` on Linux | `breaker-baseline.json` (the baseline of scheduled task names), `breaker-seen.json` (events already reported), `breaker.json` (firewall rules written and their expiry times) | Just delete them; the next reading builds a new baseline |
| Local storage of the browser or the desktop shell, key `athena-bots-v1` | The conversations in the left column and the latest 80 messages of each conversation | Delete the conversations in the interface, or clear the browser's site data |
| `.env` | The database path and the keys you entered | Manage it yourself; do not commit it |

## 6. Things that are never read

- The clipboard and the keyboard.
- File contents. There are only two exceptions, and from them only counts and names are taken: matched lines in the authentication log, and the commands in crontab. The basics check also reads the names of the keys in `.env` and the file's mode, looks for key-shaped strings in the build output and the source, and reads the SSH configuration file; key values are compared in memory only and never stored or shown. Separately, when you ask for a security audit, Athena reads this repository's own source, read-only, and sends excerpts only to the local model; it reads no other folder. When the detection station of a playbook replays, it reads the sshd lines of the system sign-in log and the web server's access log, only to count, and keeps none of those lines; when the recon station looks at web roots, the private-key folder and the home folder, it reads file names, modification times and permissions only.
- Process command-line arguments. Only process names are read.
- Screen and camera images do not leave the page: inside the page they are shrunk to a 96×54 thumbnail, and only brightness, the share of red and the amount of change are computed. For the microphone, only the volume is computed; nothing is transcribed.
- Other machines on the local network. Athena does not scan anything.
