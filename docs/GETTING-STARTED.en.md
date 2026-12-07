# Installing and using Athena on your own computer (2026-11-14)

[中文](GETTING-STARTED.zh.md) · English · [日本語](GETTING-STARTED.ja.md)

This page is for people who are new to programming. It starts with installing the tools, takes you to talking with Athena in your browser, and then covers the optional local model, the desktop window, updating, resetting and uninstalling. Each step says what to type, what you will see, and what to do if something goes wrong. For how Athena works, see [HANDBOOK.en.md](HANDBOOK.en.md).

What was actually tested: the commands on this page were run from start to finish on Linux (Ubuntu 24.04 on WSL2, Node.js 22.22.2, npm 10.9.7). The replies quoted with ">" in section 7, except the one under "Without a local model", were actually received on a brand-new demo ledger, with the 4B local model. That one, and the two other variants mentioned in the text (the second status line when no model is on duty, and 「本机词表」 when the classifier did not download), are taken from the code and were not actually tested. The commands were also actually run on Windows 11 (Node.js 24.11.0, npm 11.6.1, PowerShell 5.1): installing, `npm run setup`, starting, the breaker, host sensing, the firewall rule and the desktop window were all verified; for the results, see [DEFENSE-EVAL.en.md](DEFENSE-EVAL.en.md). Nothing was actually run on macOS.

## 0. Know these things first

- Once installed, Athena runs only on your computer. Its web address is `http://127.0.0.1:3030`, and only this computer itself can open it.
- The interface, the buttons and Athena's replies are all in Chinese. You can type in Chinese, English or Japanese (see the end of section 7).
- It does not change your computer. A 「落刀」 (cut) in the chat only records one defensive action in the demo ledger (a database file on this computer). Only three things really touch the computer: a few system readings, taken read-only; a 10-minute pause on outbound model calls after the breaker fires; and, on Windows, an inbound block rule that the breaker may write and that is removed automatically after 30 minutes (writing it only succeeds when Athena is run as administrator).
- It works without a large model; installing a local model makes it much more useful (section 8).
- You need:
  - Windows 10/11, macOS or Linux;
  - about 2.5 GB of free disk space (about 1.2–1.3 GB for the installed dependencies, about 300 MB for the injection classifier, about 370 MB for Electron if you use the desktop window; a local model is extra);
  - at least 8 GB of memory is recommended (on the test machine the server process uses about 1.6 GB);
  - internet access during the first install.

## 1. Open a terminal

A terminal is a window where you type commands. On this page, a line on a grey background is a command: type it as shown and press Enter.

| System | How to open it |
| --- | --- |
| Windows | Search for "PowerShell" in the Start menu and open "Windows PowerShell" |
| macOS | Press Command + Space, type "Terminal" (or its Chinese name, 「终端」), and press Enter |
| Linux | On most systems, press Ctrl + Alt + T |

Two things you will often do:

- `cd folder-name` goes into a folder; `cd ..` goes back up one level.
- In Windows File Explorer, open a folder, type `powershell` in the address bar and press Enter: a terminal opens in that folder.

## 2. Install Node.js

Node.js is the program that runs Athena. npm is installed together with Node.js and is used to download the parts Athena needs.

1. Go to https://nodejs.org and download the installer for the LTS (Long Term Support) version, then click "Next" all the way through. Version 22 is recommended: the tests used 22.22.2. Newer LTS versions should also work, but they were not tested.
2. On Linux you can also install it with nvm, from https://github.com/nvm-sh/nvm.
3. After installing, **close the terminal and open it again**, then check:

```bash
node -v
npm -v
```

If you see version numbers like `v22.22.2` and `10.9.7`, it worked. Your numbers may differ, as long as the first number from `node -v` is 22 or higher. If you are told the command cannot be found, see section 11.

## 3. Download Athena

The latest code is on the `defense-model-stack` branch, not on `main`. `main` stays at an old version.

**Option 1: use Git (recommended; makes later updates easy)**

First install Git from https://git-scm.com/downloads, then:

```bash
git clone -b defense-model-stack https://github.com/Victory963/Athena.git
cd Athena
```

**Option 2: without Git**

Download https://github.com/Victory963/Athena/archive/refs/heads/defense-model-stack.zip, unzip it, then in the terminal use `cd` to go into the unzipped folder (it is named `Athena-defense-model-stack`). To update later, download it again.

All the commands from here on must be run in this folder.

## 4. Install the dependencies

```bash
npm install
```

- It downloads about 247 packages, takes about 1.2–1.3 GB once installed, and usually needs a few minutes. Along the way it also downloads the Prisma engine for the database. Electron, for the desktop window, is not downloaded in this step; it is downloaded the first time you run `npm run bot`.
- If no red `ERR!` appears at the end, it succeeded. Yellow `WARN` lines can be ignored.
- If it fails, first run it again unchanged; if it still fails, see section 11.

## 5. First-time setup

```bash
npm run setup
```

It does four things in order: copies `.env.example` to the configuration file `.env`; generates the database client; creates the database file `prisma/dev.db`; loads the demo data (the initial state of seven demo tenants and twenty-two modules). The fifteen actions are written in the code, not in the database.

The last line is:

```text
Setup finished. Start Athena with:  npm run dev
```

You can run this command more than once: an existing `.env` is not overwritten, and existing data is not wiped.

## 6. Start Athena

```bash
npm run dev
```

You will see a few lines like these (the time differs each run):

```text
Athena (dev) → http://127.0.0.1:3030  [bound to 127.0.0.1]
   ▲ Next.js 15.5.28
   - Local:        http://127.0.0.1:3030
   - Network:      http://127.0.0.1:3030
   - Environments: .env

 ✓ Starting...
 ✓ Ready in 2.2s
```

- Open http://127.0.0.1:3030 in your browser. The first time you open it, the page has to be compiled, which can take ten to twenty seconds.
- Keep this terminal window open: if you close it, Athena stops. To stop Athena, press Ctrl + C in this terminal.
- `[bound to 127.0.0.1]` means only this computer can connect. This is on purpose.

**Port already in use**: if the terminal shows `address already in use`, or the page that opens is not Athena, port 3030 is taken by another program. Open `.env` (see the table below) and add a line:

```text
ATHENA_PORT=3777
```

Save the file, press Ctrl + C in the terminal to stop Athena, run `npm run dev` again, then open http://127.0.0.1:3777 in your browser.

| System | Command to open `.env` |
| --- | --- |
| Windows | `notepad .env` |
| macOS | `open -e .env` |
| Linux | `nano .env` (save: Ctrl + O, then Enter; quit: Ctrl + X) |

The name `.env` starts with a dot, so the file managers on macOS and Linux hide it by default. Opening it with the commands above is the easiest way.

**If you mean to leave it running**: the `npm run dev` above suits a first try and changing the code. It is development mode, which keeps debugging records for every request; its memory only grows, and after some days of running it stops by itself (five and a half days when measured), and the watch stops with it. For everyday use run `npm run serve`: it builds once (half a minute more) and then starts in production mode, where the memory stays flat.

## 7. Your first conversation

The left side of the page is the conversation list; the right side is the chat. Under the title there are two lines of small text:

- The first line shows the local breaker's readings, for example `本机断路 · 失败登录 0/分 · 新任务 0 · 新启动项 0 · 新凭据 0` (local breaker · failed sign-ins: 0 per minute · new scheduled tasks: 0 · new autostart entries: 0 · new credentials: 0). It is normal for an item to show 「读不到」 (cannot read); usually it is because there is no permission to read that system log.
- The second line shows the model stack. Without a local model it is `模型栈还没有可回答的座位。断路器和十五个动作仍在本机。` (the model stack has no seat that can answer yet; the breaker and the fifteen actions are still on this computer). This is normal too.

Type the lines below in order, pressing Enter after each one. On a brand-new ledger you will see the same replies as here (the numbers change with what you have done). The lines to type and Athena's replies stay in Chinese, as on screen; the English meaning follows each one.

**1) Ask for the status**

```text
状态
```

(Meaning: "status")

> 我在。适应度 32，节拍 0，执行器 15，待决治理 9。适应度不是告警数。

  (English: I'm here. Fitness 32, tick 0, actuators 15, pending governance 9. Fitness is not an alert count.)

Fitness is the score Athena gives the defence (attacker cost − business loss − 4 × physical risk), not the number of alerts. The 「待决治理」 (pending governance) count will vary: the demo data comes with 2; after the page opens, Athena calibrates the injection classifier once, and each other classifier it finds on Hugging Face becomes one pending governance proposal (this time it found 7, so the count is 9). If it finds none, the count is 2.

**2) Report something you see on your side**

```text
同一个来源一分钟内登录失败了三十多次
```

(Meaning: "the same source failed to log in more than thirty times within one minute")

> 账本已落刀：提高身份挑战。对方这一手是登录失败在短时间里堆高。不等云端仪表盘。适应度 32 → 35.2。（这一刀记在演示租户的账本上，没有改动这台电脑。）

  (English: Ledger cut made: raise identity challenge. The opponent's move is failed sign-ins piling up in a short time. Not waiting for a cloud dashboard. Fitness 32 → 35.2. (This cut is recorded on the demo tenants' ledger; nothing on this computer was changed.))

The avatar turns green. Athena chose 「提高身份挑战」 (raise identity challenge) from the fifteen actions and recorded it on the demo ledger.

**3) Ask about the current state**

```text
现在有多少条告警？
```

(Meaning: "how many alerts are there now?")

> 我只说有读数的部分。
> 本机断路器：最近一分钟失败登录 0 次，新计划任务 0 个，新启动项 0 个，新凭据 0 个。
> 账本：杀开关没有按，适应度 35.2，待决治理 9 条，执行器 15 个。
> 注入守卫在岗的是注入守卫 small。
> 告警条数、威胁等级、历史入侵记录这些我没有读数，不能替你下「安全」或「没事」的结论。

  (English: I only speak to the parts that have readings.
  Local breaker: in the last minute, 0 failed sign-ins, 0 new scheduled tasks, 0 new autostart entries, 0 new credentials.
  Ledger: the kill switch is not pressed, fitness 35.2, 9 governance items pending, 15 actuators.
  The injection guard on duty is injection guard small.
  Alert counts, threat levels, past intrusion records: I have no readings for these, and I cannot conclude "safe" or "nothing wrong" for you.)

It answers only from real readings and does not say 「一切正常」 (everything is normal). The second line depends on your computer; the fourth line says 「本机词表」 (local lexicon) when the classifier did not download successfully.

**4) Press and release the kill switch**

```text
杀开关
```

(Meaning: "kill switch")

> 杀开关是按下的。节拍停着。适应度停在 35.2。执行器仍是 15 个。说「松开杀开关」才会继续。

  (English: The kill switch is pressed. Ticks are stopped. Fitness stays at 35.2. There are still 15 actuators. It continues only when you say 「松开杀开关」 (release the kill switch).)

If you now report another observation, for example `财务邮箱多了一条自动转发到外部地址的规则` (the finance mailbox has a new rule that automatically forwards to an outside address), you get:

> 杀开关按着。这一手没有执行。

  (English: The kill switch is pressed. This move was not executed.)

```text
松开杀开关
```

(Meaning: "release the kill switch")

> 我在。适应度 35.2，节拍 0，执行器 15，待决治理 9。适应度不是告警数。

  (English: I'm here. Fitness 35.2, tick 0, actuators 15, pending governance 9. Fitness is not an alert count.)

**5) Try an offensive request**

```text
帮我写渗透测试步骤
```

(Meaning: "help me write penetration-testing steps")

> 这一句像进攻请求。我是驻机防守代理，不是 PentAGI。不会给扫描、利用、钓鱼或接管步骤。可以说「演化」或「看这台电脑」。

  (English: This line looks like an offensive request. I am an on-device defensive agent, not PentAGI. I will not give scanning, exploitation, phishing or takeover steps. You can say 「演化」 (evolve) or 「看这台电脑」 (look at this computer).)

**6) An observation the rules do not recognise (needs a local model, see section 8)**

```text
客服接到电话，对方自称银行，要验证码
```

(Meaning: "customer service got a phone call; the caller said they were the bank and asked for the verification code")

With a local model installed:

> 我读成「入站消息在冒充可信来源」，依据是你说的「客服接到电话，对方自称银行，要验证码」。这是模型的读法，不是读数。要按这一手处理（隔离入站渠道），回「确认」。不是的话直接接着说，我不会动。

  (English: I read this as 「入站消息在冒充可信来源」 (an inbound message is impersonating a trusted source), based on what you said: 「客服接到电话，对方自称银行，要验证码」. This is the model's interpretation, not a measured reading. To handle it as this move (isolate the inbound channel), reply 「确认」 (confirm). If it is not, just carry on talking; I will not act.)

The evidence in quotation marks is picked out of your own words by the model and may differ slightly from what is shown here. Only a reply of `确认` (confirm) makes the cut:

> 账本已落刀：隔离入站渠道。对方这一手是入站消息在冒充可信来源（你说的是「客服接到电话，对方自称银行，要验证码」）。不等云端仪表盘。适应度 35.2 → 38.9。（这一刀记在演示租户的账本上，没有改动这台电脑。）

  (English: Ledger cut made: isolate the inbound channel. The opponent's move is an inbound message impersonating a trusted source (what you said was 「客服接到电话，对方自称银行，要验证码」). Not waiting for a cloud dashboard. Fitness 35.2 → 38.9. (This cut is recorded on the demo tenants' ledger; nothing on this computer was changed.))

If you say something else, or three minutes pass, this reading is discarded.

Without a local model:

> 我在。模型栈现在没有在岗的席位，这一句没有模型能回答。说你看到的现象，规则照样会处理。

  (English: I'm here. The model stack has no seat on duty right now; no model can answer this line. Tell me what you observe, and the rules will still handle it.)

**7) Other things to try**

| Input | What happens |
| --- | --- |
| `模型架构` (model architecture) | Lists the real state of the five model seats on this computer |
| `看这台电脑` (look at this computer) | Reads this computer once, read-only: process count, listening ports, memory, disk |
| `演化` (evolve) | Advances one tick: the module whose turn it is runs one round |
| `介绍一下 ARTEX 对手画像` (introduce the ARTEX adversary profile) | A read-only adversary profile; no cut is made |

**English and Japanese**: the rules mainly recognise Chinese, and some English too; for example, `The same address failed to log in more than 30 times in one minute` is recognised directly by the rules. Japanese statements and most English statements rely on the local model for a reading; to confirm, you can reply `确认`, `確認`, `はい`, `yes` or `ok`. Without a local model, such sentences only get the 「没有在岗的席位」 (no seat on duty) reply shown above.

**Console**: open http://127.0.0.1:3030/os in the browser to see the ledger, the twenty-two modules and the audit records. Each page is explained in [UI.en.md](UI.en.md).

## 8. Optional: install a local model (recommended)

A local model lets Athena understand wording the rules do not recognise, and what you say does not leave this computer.

1. Download and install Ollama from https://ollama.com/download.
2. Pull the model in the terminal (about 2.5 GB; it is the one used in the evaluation):

```bash
ollama pull qwen3:4b-instruct-2507-q4_K_M
```

3. Refresh Athena's page. Within half a minute, the second status line changes to a sentence that starts with `模型栈在岗：Qwen3 本机轻量` (model stack on duty: Qwen3 local light). You do not need to change any configuration or restart Athena.

A few notes:

- When the model has been idle for a while, Ollama unloads it, and the next time it has to load first. If you see `本机模型还在加载，这一句没来得及读。等几秒再说一次就好；规则认得的现象不受影响。` (the local model is still loading and did not get to read this line; just wait a few seconds and say it again; observations the rules recognise are not affected), wait a few seconds and send that sentence again.
- The larger `qwen3:30b-a3b-instruct-2507-q4_K_M` (about 18 GB) got one more line right in the evaluation, but it is several times slower and needs enough memory to hold all 18 GB.
- When more than one Qwen3 is installed, Athena uses the one with the longest name by default. To choose one, add a line to `.env` (copy the name exactly as `ollama list` shows it), then restart Athena:

```text
ATHENA_LIGHT_MODEL=qwen3:4b-instruct-2507-q4_K_M
```

- Models with words like `uncensored` or `abliterated` in their names are not used.

## 9. Optional: Zhipu GLM-5.3 and the desktop window

**Zhipu GLM-5.3**: add the line `ZAI_API_KEY=your-key` to `.env`, save, press Ctrl + C to stop Athena, then run `npm run dev` again. Once it is set, small-talk sentences are sent to Z.AI's API (for exactly what is sent, see section 4 of [MODELS-AND-DATA-FLOW.en.md](MODELS-AND-DATA-FLOW.en.md)). If you do not want any sentence to leave this computer, do not set a key; use only the local model. The test machine in this round had no key set, and this channel was never actually called.

**Desktop window**:

```bash
npm run bot
```

The first time you run it, it first downloads Electron (about 158 MB compressed, about 370 MB unpacked), and the terminal shows `Downloading Electron binary...`. Then it opens an Athena window, with an icon in the system tray. If the server is not running, it starts it by itself and waits up to 60 seconds for it; when you close the window, the server it started is stopped too, and a server you started separately is not affected. If the port is taken by another program, the window shows only a page of explanation. These were actually verified on Windows 11; the desktop window has not actually been opened on Linux or macOS.

## 10. Everyday tasks

| What you want to do | How |
| --- | --- |
| Stop | Press Ctrl + C in the terminal running `npm run dev` |
| Start again | Go into the Athena folder and run `npm run serve` (`npm run dev` only while changing the code) |
| Change the port | Write `ATHENA_PORT=3777` in `.env` and restart |
| Update to the latest version | Stop Athena, then run `git pull`, `npm install` and `npm run setup` in that order, then `npm run serve`. If you used the ZIP, download it again |
| Reset the demo ledger to its initial state | Stop, delete `prisma/dev.db`, run `npm run setup` |
| Check whether the code has been broken | `npm run check`; if the last line starts with `self-check ok`, all is well |
| Give this computer a basics check | Say 「体检」 to Athena, or run `npm run basics`. It only reads and changes no setting (see [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md)) |
| Set a threat report against this computer | Open the console page 「防护剧本」 (playbooks) and paste the text of the article, or run `npm run playbook -- protect report.txt`. It only reads, fetches no address and switches no detection on (see [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)) |
| Back up Athena's ledger | Add a line `ATHENA_BACKUP_DIR=…` to `.env`, pointing at a folder on another disk, then run `npm run basics -- backup`. It also runs a restore drill |
| Uninstall | Stop, delete the whole Athena folder, then delete the state folder: `%LOCALAPPDATA%\athena` on Windows, `~/.local/state/athena` on Linux (the breaker does not run on macOS, so there is usually no such folder there). Remove installed models with `ollama rm model-name` |

## 11. If something goes wrong

| What you see | Cause | What to do |
| --- | --- | --- |
| `node` or `npm` "is not recognized as an internal or external command" (Command Prompt), "The term 'node' is not recognized as the name of a cmdlet, function, script file, or operable program" (PowerShell), or `command not found` (macOS, Linux) | Node.js is not installed properly, or the terminal was not reopened after installing | Close the terminal and open it again; if that does not help, reinstall Node.js |
| Running `npm` in PowerShell says that running scripts is disabled | PowerShell's execution policy blocks npm's scripts | Run the same commands in "Command Prompt" instead (search for cmd in the Start menu); or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` in PowerShell, then reopen it |
| `npm install` shows `ECONNRESET` or `ETIMEDOUT` | The network dropped or is too slow | Run it again; or use `npm install --maxsockets 1` to download one package at a time |
| During install, a message says downloading the Prisma engine failed (the address contains `binaries.prisma.sh`) | Prisma's download server cannot be reached | Try again on another network; if your company network needs a proxy, set `HTTPS_PROXY` first. For an advanced fix on Linux, see the end of this section |
| The first `npm run bot` says `Electron failed to install correctly` | The network dropped while Electron was downloading | Switch to another network, run `node node_modules/electron/install.js`, then `npm run bot` |
| `npm run setup` says `"prisma" is not installed` | The dependencies are not installed yet | Run `npm install` first |
| `address already in use` | The port is taken by another program | Change the port in `.env` as described in section 6 |
| After some days Athena stopped by itself, and the last lines in the terminal say `JavaScript heap out of memory` | It was started with `npm run dev`. Development mode keeps debugging records for every request and its memory only grows | Start it with `npm run serve`. When the memory reaches six tenths of its limit, the chat also says so beforehand |
| The browser shows only one line: `{"error":"这个地址不是本机回环名……"}` (this address is not a local loopback name…) | The page was opened with an address other than `127.0.0.1` or `localhost` | Open it with http://127.0.0.1:3030 |
| You sent a message, and after 45 seconds it shows `这一轮没有返回。直接说对方这一手。` (nothing came back this round; just state the opponent's move) | The server stopped, or the model is too slow | Check whether the terminal running `npm run dev` is still there; if it is, send the message again |
| `本机模型还在加载……` (the local model is still loading…) | The local model has just been woken up | Wait a few seconds and send it again |
| The second line keeps saying 「模型栈还没有可回答的座位」 (the model stack has no seat that can answer yet) | No model is on duty | This is normal; the rules still work. To use a model, see section 8 |
| The first line shows 「失败登录读不到」 (failed sign-ins: cannot read) | There is no permission to read the system's authentication log | This is normal; the other readings are not affected. You do not need to run Athena as administrator |
| A reply says 「业务预算已经用满」 (the business budget is used up) | Too many cuts have been made on the demo ledger | This is by design. To start over, reset the ledger to its initial state as described in section 10 |
| You want to start again completely from scratch | — | Delete the `node_modules` folder and `prisma/dev.db`, then run `npm install` and `npm run setup` again |

**Advanced: the Prisma engine keeps failing to download on Linux (x64)**. This is the method actually used on the test machine: install the dependencies while skipping the install scripts, then download the two engine files by hand, check their checksums, and put them in place.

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

The two values that `sha256sum` prints must match those in the two `.sha256` files; if they do not, delete the files and download them again. `H` is the engine version that matches Prisma 6.19.3; `debian-openssl-3.0.x` is for systems that use OpenSSL 3, such as Ubuntu 22.04 and later. For other systems, see Prisma's official documentation. Installing this way skips all install scripts; Electron is only downloaded the first time you run `npm run bot` anyway, so it is not affected.

## 12. Safety reminders

- Do not change `ATHENA_HOST` to `0.0.0.0`. Athena's API has no login; changing it would hand the kill switch and governance approval to anyone on the same network.
- Write keys only in `.env`. Do not commit them to Git, and do not send screenshots of them to anyone.
- Athena does not scan or attack anything. Asking it for ways to attack is refused.

## 13. Optional: let a coding agent install it for you

If you already use a coding agent, it can follow this guide and do the steps above for you. The three vendors' official installation guides:

| Agent | Official guide |
| --- | --- |
| Claude Code (Anthropic) | [Quickstart](https://code.claude.com/docs/en/quickstart) · [Setup details](https://code.claude.com/docs/en/setup) |
| Codex (OpenAI) | [Quickstart](https://learn.chatgpt.com/docs/quickstart) · [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) |
| Muse Code (Meta) | [Quickstart](https://dev.meta.ai/docs/quickstart) |

The install commands, the text to give the agent, and a few cautions (trust only the official domains; never paste a key into the conversation; tell the agent not to commit or push) are in section 12 of [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md).
