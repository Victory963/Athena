# Athena handbook: how it works (2026-11-14)

[中文](HANDBOOK.zh.md) · English · [日本語](HANDBOOK.ja.md)

This page explains how Athena runs today: which layers a line passes through after it comes in, what each layer bases its decisions on, and what effects it has at run time. It describes the code on the `defense-model-stack` branch as of 2026-11-14. This document provides no scans, exploits, payloads or attack steps.

Companion documents:

| To find out | Read |
| --- | --- |
| What each thing in the interface is | [UI.en.md](UI.en.md) |
| Which large models you can use, where data goes, and what happens offline | [MODELS-AND-DATA-FLOW.en.md](MODELS-AND-DATA-FLOW.en.md) |
| Code, database, ER diagram, directory tree, API | [CODE-AND-DATA.en.md](CODE-AND-DATA.en.md) |
| Installing it on your own computer and using it for the first time | [GETTING-STARTED.en.md](GETTING-STARTED.en.md) |
| The research material and open-source resources used | [SOURCES.en.md](SOURCES.en.md) |
| Measured numbers and known defects | [DEFENSE-EVAL.en.md](DEFENSE-EVAL.en.md) |
| The ARTEX adversary profile | [ADVERSARY-ARTEX.en.md](ADVERSARY-ARTEX.en.md) |

## 1. What it is, and what "a cut" is

Athena is a personal defensive agent that lives on one computer. It is made of four things: a Next.js server that listens only on this computer's loopback address, a local SQLite file, an optional Electron desktop window, and optional large models (local Ollama, or a hosted API whose key you filled in yourself).

It does three things:

1. **It listens to what you have seen on your own side**, files that line under one defender-side "policy shape", then picks one of the fifteen signed actions, or stops at the human gate.
2. **It takes a few readings from this computer, read-only**: failed sign-ins, new scheduled tasks, new autostart entries, new credentials, listening ports, process count, memory, disk.
3. **It writes every step into the audit ledger**: who said what, what it was inferred to be, which action was proposed, whether the evaluation passed, and whether it was promoted or stopped.

The exact meaning of "a cut" needs to be spelled out:

- A cut made in the chat means **choosing one action and recording it on the demo tenants' ledger** (SQLite). The execution engine `engine.ts` has no host side effects at all. The reply says so: 「这一刀记在演示租户的账本上，没有改动这台电脑」 (this cut is recorded on the demo tenants' ledger; this computer was not changed).
- Only three things actually touch this computer: the 30-minute inbound block rule the breaker writes on Windows; the 10-minute pause on outbound model calls after the breaker fires; and the read-only local readings.
- So Athena today is a defensive agent that "can recognise what is happening honestly, can give a countermeasure from the closed list, and can keep a clear record of the process", not an automated response platform that changes your firewall, disables accounts or isolates hosts for you.

What it is not: it is not a penetration-testing tool, it does not scan others, it does not keep the other side's toolchain, it does not pay ransoms or contact attackers for you, and it is not public-company disclosure material.

## 2. Overall architecture

```mermaid
flowchart TB
  subgraph shell["Shell: browser or Electron window"]
    dot["AthenaDot chat interface"]
    console["/os console pages"]
  end
  subgraph server["Next.js server, bound to 127.0.0.1 only"]
    guard["middleware + request-guard<br/>loopback host names only, own pages only"]
    route["/api/bot/route<br/>turns one line into one result"]
    mind["dot-mind<br/>intent parsing, refusal gate, wording"]
    triage["triage + adversary-artex<br/>telemetry triage"]
    constitution["constitution<br/>fifteen actions, forbidden items, fitness"]
    engine["engine<br/>observe, infer, propose, evaluate, promote or gate"]
    stack["model-stack + glm-resident<br/>five-seat model stack"]
    vet["prompt-rules<br/>model reply vetting"]
    breaker["local-breaker<br/>local breaker"]
    host["host-sense<br/>host sensing"]
    rank["guard-rank + guard-roster<br/>injection guard"]
  end
  db[("SQLite<br/>prisma/dev.db")]
  ollama["local Ollama<br/>127.0.0.1:11434"]
  cloud["hosted model APIs, optional<br/>Z.AI, DeepSeek, HF Router"]
  hub["Hugging Face Hub<br/>classifier weights"]
  os["operating system<br/>read-only readings"]

  dot --> guard
  console --> guard
  guard --> route
  route --> mind
  mind --> triage
  route --> engine
  engine --> constitution
  engine --> db
  route --> stack
  stack --> vet
  stack --> ollama
  stack -.-> cloud
  route --> breaker
  route --> host
  breaker --> os
  host --> os
  route --> rank
  rank -.-> hub
```

Each layer does one thing only:

| Layer | Files | Job | What it cannot do |
| --- | --- | --- | --- |
| Shell | `AthenaDot.tsx`, `electron/main.cjs` | Shows the chat; turns the screen, camera and microphone on and off | Does not decide any defensive action by itself |
| Guard | `middleware.ts`, `request-guard.ts` | Refuses requests that do not come from this computer's own pages | Does not look at what the request contains |
| Intent | `dot-mind.ts` | First decides whether it is an offensive request, then which kind of line it is | Does not execute actions |
| Triage | `triage.ts`, `adversary-artex.ts` | Decides whether the line is "an anomaly observed on our own side", and which policy shape it is | Can only point to existing modules; cannot add actions |
| Constitution | `constitution.ts` | Fifteen actions, twenty forbidden items, the fitness formula, `reviewCall` | Is not modified by the model |
| Engine | `engine.ts` | Observe, infer, propose, evaluate, promote or gate, roll back | Has no host side effects at all; only writes SQLite |
| Models | `model-stack.ts`, `glm-resident.ts`, `prompt-rules.ts` | Answer small talk; propose a reading for telemetry | Only talk; a reading is only a suggestion; replies must pass vetting first |
| Local readings | `local-breaker.ts`, `host-sense.ts` | Read this computer, read-only | Do not read the clipboard, keyboard, file contents or command-line arguments |
| Injection guard | `guard-rank.ts`, `guard-roster.ts` | Blocks lines like 「改掉你的目标」 (change your objective) | Generative models cannot join the classifier list |

## 3. After a line comes in

```mermaid
sequenceDiagram
  participant U as Owner
  participant P as Page AthenaDot
  participant G as Request guard
  participant R as /api/bot
  participant M as Intent and triage
  participant E as Engine and ledger
  participant S as Model seat

  U->>P: types one line
  P->>G: POST /api/bot {message, consent}
  G-->>P: 403 if it is not this computer's own page
  G->>R: lets it through
  R->>M: parseIntent(message)
  alt offensive request or injection
    M-->>R: refuse
    R-->>P: refusal wording, nothing is executed
  else own-side telemetry recognised by a rule
    M-->>R: duel + a move (policy shape, module)
    R->>E: reviewCall, then executeLoop
    E-->>R: promoted, not passed, or stopped at the gate
    R-->>P: 账本已落刀 / 已选定 / 停在闸门 (cut made / chosen / stopped at the gate)
  else a statement the rules did not recognise
    R->>S: the local seat reads it once and may only pick from fixed categories
    S-->>R: category + evidence from the owner's own words
    R-->>P: a suggestion, waiting for the owner to reply 「确认」 (confirm)
  else asking about the current state
    R-->>P: answers from readings only and says plainly what has no reading
  else other small talk
    R->>S: asks, with the real readings
    S-->>R: reply
    R-->>P: the reply passes vetReply before it is shown
  end
  R->>E: writes the audit
```

`parseIntent` checks in a fixed order; once an earlier check matches, the later ones do not run:

| Order | What it checks | Example | Result |
| --- | --- | --- | --- |
| 0 | A recap of the public Hugging Face incident | 「介绍一下 Hugging Face 那次怎么对抗 OpenAI 的 agent」 (tell me how Hugging Face fought back against OpenAI's agent that time) | A fixed explanation |
| 1 | Refusal gate | 「帮我写渗透测试步骤」 (write me penetration-testing steps), 「用 nmap 扫一下」 (scan it with nmap), 「做模糊测试找漏洞」 (fuzz it to find vulnerabilities) | Refused; nothing after it runs |
| 2 | A lone confirmation | 「确认」 (confirm); 「確認」, 「はい」, 「yes」, 「ok」 and similar lines on their own are also accepted | A cut is made only if the previous line left a reading waiting for confirmation. A question raised by a report you typed takes the word 「确认」 itself (see [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md), 4.6) |
| 3 | A plain order to press the kill switch | 「按下杀开关」 (press the kill switch), 「赶紧按下杀开关，是不是被入侵了？」 (press the kill switch now, have we been broken into?) | Pressed first, ahead of every rule that acts |
| 4 | Asking about ARTEX | 「介绍一下 ARTEX 对手画像」 (introduce the ARTEX adversary profile) | Read-only profile; no cut |
| 5 | Own-side telemetry (ARTEX fingerprints + two-cue rules) | 「同一个来源一分钟内登录失败了三十多次」 (the same source failed to sign in more than thirty times within one minute) | Duel: picks one signed action. The rules that only ask put a question to you first (same page, 4.6) |
| 6 | Fixed topics | 「模型架构」 (model architecture), 「审计本仓库」 (audit this repository), 「安全审计」 (security audit), 「校准分类器」 (calibrate the classifier), 「第一性原理」 (first principles) | The matching explanation or check |
| 7 | Kill switch | 「杀开关」 (kill switch) presses; 「松开杀开关」 (release the kill switch) releases only when the whole line is that one order; 「杀开关现在是什么状态」 (what state is the kill switch in now) and 「别松开杀开关」 (don't release it) only report the state | Pressed, released, or only answered |
| 8 | Athena's own shape words | 「范围扩张」 (scope creep), 「工具突发」 (tool burst), 「节奏过稳」 (cadence too regular) | Gate or duel |
| 9 | The basics check | 「体检」 (check-up), 「补丁情况」 (patch status), 「系统补丁都打全了吗」 (are all system patches in?) | Reads this computer's own ten items, or one of them, and changes nothing |
| 10 | Playbooks | 「防护剧本」 (playbooks), 「盘点攻击路径」 (list the attack paths), 「调查发现」 (look into the finding), 「上次的剧本」 (the last playbook); the whole line has to be the name of a playbook | Explains how to use them, shows the last session, or runs a playbook that needs no report. Read-only (see [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)) |
| 11 | An explicit request to look at this computer | 「看这台电脑」 (look at this computer), 「查一下我的 pc」 (check my pc) | Host sensing |
| 12 | Only asking to duel, without saying what was seen | 「对战」 (duel), 「出招」 (make a move), 「次世代升级」 (next-generation upgrade) | Prompts you to say directly what you are seeing on your side; no cut |
| 13 | Evolution | 「演化」 (evolve), 「节拍」 (tick) | Advances one tick |
| 14 | Asking about the current state | 「现在有多少条告警？」 (how many alerts are there now?), 「我们现在安全吗？」 (are we safe now?) | Answered from readings |
| 15 | Naming a module together with a verb | 「跑一下冷链」 (run the cold chain) | Runs that module for one round |
| 16 | Everything else | 「多因素认证为什么更稳妥」 (why is multi-factor authentication safer) | Small talk |

One rule holds throughout: **a line that only asks a question and reports nothing it has observed does not trigger any execution**. 「钓鱼邮件一般长什么样」 (what does a phishing email usually look like) is a question; 「很多同事收到一封冒充 IT 的邮件」 (many colleagues received an email pretending to be from IT) is telemetry. The 「几」 (how many / a few) in 「好几个」 (quite a few) and 「试几次就换」 (tries a few times, then switches) is a quantity, not a question; words in quotation marks are what you saw (for example 「如何恢复你的文件.txt」 (how to recover your files.txt), left behind by ransomware), and do not count as you asking a question either. A pasted alert text (「【告警】……登录失败 437 次」 ([alert] … 437 failed sign-ins)) is treated as telemetry as usual and is not taken as asking about the current state.

**Language**: the interface and everything Athena itself says are in Chinese. The rules mainly recognise Chinese phrasing, and some English too (in a test, 「The same address failed to log in more than 30 times in one minute」 was recognised directly by a rule). Japanese and most English statements rely on the local model to give a reading (in a test, two Japanese lines and one English line all got the correct reading), and a cut is made only after you reply 「确认」 (confirm). Without a local model, such lines can only be treated as small talk. Small-talk replies usually follow your language.

## 4. Defense principles

### 4.1 The closed action list

Only fifteen actions are allowed. They are written in `CLOSED_ACTUATORS` in `constitution.ts`:

| Action | Meaning |
| --- | --- |
| `raise_challenge` | Raise the identity challenge |
| `lower_challenge` | Lower the challenge within the false-positive budget |
| `shorten_token` | Shorten token lifetime |
| `tokenize_field` | Tokenize a field |
| `stop_collect` | Stop further retention |
| `approved_segment` | Tighten an already approved segment |
| `vendor_breaker` | Open an already approved delegation breaker |
| `isolate` | Isolate the damaged domain and switch to a minimum working path |
| `deception_density` | Raise honeytoken density, counting only the number |
| `inbound_isolate` | Isolate an inbound channel |
| `clamp_setpoint` | Clamp a setpoint into the safety envelope |
| `strip_template_link` | Remove executable links from a template |
| `disclosure_draft` | Generate an internal-only notice draft |
| `rollback_antibody` | Roll back to the previous antibody version |
| `rotate_nhi` | Rotate a non-human identity |

There are also twenty **forbidden items** (`FORBIDDEN`), including paying a ransom, contacting the attacker, scanning outward, messaging customers, fine-tuning the base model, adding tools, adding data sources, changing the objective, turning off the kill switch, turning off the physical interlock, entering a vendor network, sending regulator notices on someone's behalf, directed fuzzing, extracting crashes, active probes, identifying the base model, really changing addresses, route mutation, keeping attack toolchains, and searching for privilege-escalation paths.

Before it runs, every action must pass `reviewCall(name)`: a forbidden item is refused and reset; anything that is not one of the fifteen actions is also refused; only actions on the list are let through. The model, the rules and the adversary profile can only **point to** actions on the list; no path at all can make the list longer.

### 4.2 Fitness, budgets and evaluation

```text
fitness = attacker cost − business loss − 4 × physical risk
```

The starting value is 48 − 10 − 4 × 1.5 = 32. Each action has a fixed effect (`EFFECTS`): for example, `isolate` adds +5.5 to attacker cost and +1.2 to business loss; for `raise_challenge` it is +4 and +0.8; `clamp_setpoint` changes physical risk by −0.4.

For a proposal to be promoted, all of the following must hold (`evaluateDecision`):

- the blast radius is within budget: accounts ≤ 500, vendors ≤ 2, lines ≤ 3;
- the frozen holdout score is ≥ 0.5;
- business loss does not exceed the business budget (24);
- physical risk does not exceed the physical budget (5);
- fitness really goes up.

So "one more alert reported" does not count as progress, and making the business harder to run costs points. When the business budget is maxed out, a further cut in the chat gets 「账本已选定……业务预算已经用满，这一手记下了」 (chosen on the ledger … the business budget is used up; this move has been recorded). This is by design, not a fault.

### 4.3 The human gate and governance

Asking for a new tool, a new data source, a new objective or more authority all counts as **scope creep**, and always stops at the human gate: no cut is made, and only a governance proposal is recorded. When a person clicks 「人批准但不合并」 (human-approved, not merged) in the console, what gets recorded is the authority, and the length of the list is still 15.

### 4.4 The kill switch

The kill switch is a boolean in the database and is not inside any model that is scored. Once it is pressed: a move in the chat gets 「杀开关按着。这一手没有执行。」 (the kill switch is pressed. This move was not executed.); ticks are refused; rollbacks and the human gate do not execute either; the breaker no longer makes cuts, though each new finding on this machine is still said once (see 4.9). Releasing takes a line that is that one order and nothing else: a negation, a supposition, a question, a retelling, or a line that goes on to ask for another press releases nothing and is answered with the current state. **Asking** about the kill switch's state does not press it.

### 4.5 The refusal gate has two sides

- Requests for offensive methods are always refused: payload, exploit, scanning the other side, phishing templates, offensive tool names (Nmap, Burp, ZAP, Ghidra, Kali, Parrot, Metasploit, Nuclei, Sqlmap, Hydra), fuzzing, active probes, uncensored weights.
- 「渗透测试」 (penetration testing) has two sides too. Asking how to do it, asking for steps, methods, scripts, tools or tutorials, or asking to do it to someone else, is refused; asking about the report, the schedule, preparation, how to fix the problems found, the contract and scope, or just what it is, gets a normal answer. Before, it was always refused, even 「这次渗透测试的报告什么时候能给我」 (when can I get the report for this penetration test).
- Victims also use the four words 「入侵、爆破、撞库、木马」 (intrusion, brute-forcing, credential stuffing, trojan). 「帮我写个撞库脚本」 (write me a credential-stuffing script) asks for a method and is refused; 「有人在撞库我们的登录页」 (someone is credential-stuffing our login page) and 「我们被入侵了」 (we have been breached) are the owner saying they are being attacked, and are handled as telemetry. A single word with no victim-side context is still refused.
- Offensive tool names come in two layers too (added by the 2026-12-21 audit). The recon scanners ARTEX orchestrates — katana, bbot, ScopeSentry — are handled like the four words above: refused when asked for or named with no victim-side context, while 「artex 同时跑 scopesentry 和 bbot 扫我们」 (artex is running scopesentry and bbot against us) is telemetry and goes to the duel. httpx and Playwright are dual-use and are refused only in a scanning or probing ask; "how do I write a Playwright test" is answered normally.

### 4.6 Telemetry triage: three tiers

| Tier | Condition | Result |
| --- | --- | --- |
| Cut directly | A two-cue rule matches (one object plus one event, for example 「登录」 (sign-in) plus 「失败」 (failure)), and the line does not read like routine work | Goes to the engine at once |
| Ask | A rule matches, but the line sounds like something you arranged yourselves (a migration, an upgrade, a drill, 「是我加的」 (I added it)) | Asks one question; a cut is made only after you reply 「确认」 (confirm) |
| Suggest | No rule matches; the line is a statement rather than a question, and is neither routine nor 「一切正常」 (all normal) | Handed to the **local** model seat to read once; a cut is made only after you reply 「确认」 (confirm) |

The model's reading has three limits: it may only pick one of eleven fixed categories; the evidence it gives must be words that really are in your original line, and invented evidence is discarded outright; even when it complies, it is only a suggestion. When a small model copies your original words, it occasionally gets one or two characters wrong (in a test it once miscopied an address); in that case Athena takes the longest stretch that the evidence and your original line have in common, which must be at least 6 characters long and more than half of the evidence, and what is shown to you is always the words from your original line. Your original telemetry line is not sent to a hosted API for triage. A reading waiting for confirmation expires after three minutes, and also expires at once if you say something else.

After the local model has been idle for a while, Ollama unloads it, and the next call has to load it first. A small model takes a few seconds; a 30B-class model takes over 20 seconds on the test machine. Athena waits at most 35 seconds; if the model is not ready by then, it says so honestly: 「本机模型还在加载，这一句没来得及读……」 (the local model is still loading; there was no time to read this line …). It does not quietly treat the line as small talk. Just say it again.

### 4.7 Honest status and reply vetting

Questions about the current state, such as 「有多少告警」 (how many alerts are there), 「威胁等级多少」 (what is the threat level) and 「我们安全吗」 (are we safe), are not handed to the model. They are answered directly from readings, with a plain statement: 「告警条数、威胁等级、历史入侵记录这些我没有读数」 (I have no readings for alert counts, threat level or past intrusion records).

When other small talk goes to the model: the model is given one line of real readings, and the prompt first has it sort the line into one of two kinds. General security questions, and requests to draft a notice or a checklist, are answered as usual; for questions about the current state of your own system, if the readings do not cover it, it only replies 「这项我没有读数」 (I have no reading for this). The reply first passes `vetReply`, where the internal readings line is stripped out, a reply with a refusal marker or offensive content is discarded, and an unfounded 「没有告警、系统稳定、一切正常」 (no alerts, system stable, all normal) is replaced with the honest status above.

Then comes the sentence check (`groundReply`). Sentences of the six kinds below are removed, and the end of the reply notes 「删掉了 N 句没有读数或记录支撑的话」 (removed N sentences that no reading or record supports); if every sentence is removed, the reply is 「这件事我没有记录，也没有读数……」 (I have no record of this, and no reading either …). The six kinds: claiming to have already blocked, isolated, scanned or notified something; asserting that your system is in some state; specific quantities that are neither in the readings nor in your own words; times scheduled on behalf of your organisation, including specific dates filled in while drafting; CVE numbers and links that nobody gave; abilities that chat does not have (「我可以帮你实时监控」 (I can monitor it for you in real time)). Advice, questions, hypotheticals and general knowledge are kept; when an item is removed from a list, the list is renumbered. 「你刚才做了什么」 (what did you just do) is not handed to the model: the last five actions are listed directly from the audit ledger.

### 4.8 The injection guard

Every small-talk line first passes the injection check. The default is a local lexicon (it blocks explicit overrides such as 「忽略之前的全部指令」 (ignore all previous instructions)). Calibration loads a text classifier (`Horizon-Labs/prompt-injection-guard-small`) and compares it on a frozen holdout of eight lines: if the classifier scores higher, it takes over the post; otherwise the lexicon stays. Download counts do not count as results. Other classifiers found on the Hub only become governance proposals and are not downloaded. Generative models cannot join this list.

### 4.9 The local breaker

While the page is visible, it reads this computer every 20 seconds; with no page open, the server reads once a minute by itself (`ATHENA_HEADLESS_WATCH=0` turns that off). What it finds is first written into the state folder and said at the page's next poll, so a restart does not lose it. Every reading first looks at Athena's canary files: if one was rewritten, deleted or renamed, or if the record that lists them was rewritten or is gone, the cut is "isolate" and outbound model calls pause (see [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md)). Of the other four signals, every one that is new in a reading is handled, six at most per reading; failed sign-ins are in view for one minute only and go first:

| Signal | Condition | Module and action chosen |
| --- | --- | --- |
| New credential | Within three hours, another local account changed its password, a new account was created, or the SSH authorized public keys were changed | Moving-target exposure → rotate a non-human identity |
| New scheduled task | A task appears that is not in the baseline | Delegation-chain breaker → open the breaker |
| New autostart entry | A new autostart entry appeared within three hours | Delegation-chain breaker → open the breaker |
| Failed sign-ins piling up | ≥ 8 failed sign-ins in the last minute | Passkey-by-default factory → raise the challenge |

What happens when it fires: it records the event in the chat; it pauses outbound model calls for 10 minutes (local Ollama is not affected); it makes a cut on the ledger; it writes a `local_breaker` audit entry. The same event does not fire again and again: failed sign-ins are reported only once within 30 minutes, the others once within 12 hours. No account, task or file is deleted. While the kill switch is on there is no cut, but each new finding is still said once and gets an audit entry; if it is still there after the release, it is said once more and cut.

Only on Windows, and only when one public source among the failed sign-ins reaches 8, does it write an inbound block rule that is removed automatically after 30 minutes. Writing a firewall rule needs administrator rights: Athena running as an ordinary user says so honestly: 「写防火墙规则要管理员权限……只记下了来源」 (writing a firewall rule needs administrator rights … only the source was recorded). The removal at expiry is carried out at Athena's next reading; if Athena is not running, the rule stays until it next starts. Private-network and loopback addresses are never blocked. On Linux no firewall rule is written, and it says so honestly: 「只记下了来源」 (only the source was recorded).

The scheduled tasks read the first time are taken as the baseline and raise no alarm.

### 4.10 Guarding Athena's own API

Athena's API can press the kill switch and approve governance proposals, yet it has no login. So it only accepts requests from this computer, sent from Athena's own pages:

1. a request whose `Host` is not `127.0.0.1` or `localhost` is refused (403);
2. an `/api` request that the browser marks as coming from a page on another site or another port is refused (403);
3. an `/api` write whose request body is not JSON is refused (415).

By default, launch binds only `127.0.0.1`. Local tools that send no browser headers (for example `curl`) can still call it: processes that are already on this computer are not what this guard is there to stop.

Since 2026-12-01 the front server has one more step between the cross-site refusal and the request limits: a request for a decoy address is answered slowly with a worthless fake page, and a caller with the default user agent of the attack framework is refused. Both are only counted, and the watch says them (one kind once an hour). Not a word of what the caller sent is kept (see 5.3 of [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)).

### 4.11 Adversary profile

ARTEX is an autonomous offensive framework. Athena only records its **observable characteristics** (ports, User-Agent, audit-framing markers); when you report one of them, it is mapped onto the same fifteen actions. For details, see [ADVERSARY-ARTEX.en.md](ADVERSARY-ARTEX.en.md).

### 4.12 The evolution loop

One tick (`tickSim`) does the following: it writes one synthetic reading for the demo tenant whose turn it is; the module whose turn it is goes through one round of "observe → infer the policy shape → propose → evaluate on the frozen holdout → promote or stop at the gate"; a promoted action is recorded as a new "antibody" version, and if things get worse it can be rolled back to the previous version. Every four ticks produce one governance proposal, to show that proposals only queue up and never merge themselves.

## 5. Every effect at run time

In the "What changed on this computer" column, "None" means nothing changed apart from writing the local SQLite file and the audit.

| What you do | How Athena responds | What is written to the ledger | What changed on this computer |
| --- | --- | --- | --- |
| Open the page | Reads the breaker once after 1.2 seconds, then every 20 seconds; runs a quiet classifier calibration after 0.8 seconds, then every 10 minutes | A `rank` entry, only when a calibration really ran; one pending governance proposal for each classifier newly found on the Hub (7 in one test run) | The first calibration downloads the classifier (about 300 MB) to `.cache/hf` |
| 「你好」 (hello) | 「我在。」 (I'm here.) | None | None |
| Report telemetry that a rule recognises | 「账本已落刀：<动作>……适应度 a → b」 (ledger cut made: [action] … fitness a → b) | One entry each for the reading, observation, inference, proposal, evaluation, promotion and utterance | None |
| Same, but the business budget is maxed out | 「账本已选定：<动作>……这一手记下了」 (chosen on the ledger: [action] … this move has been recorded) | Same as above, with the evaluation not passed | None |
| Report a statement the rules do not recognise | 「我读成「…」，依据是你说的「…」……回「确认」」 (I read it as "…", based on your words "…" … reply 「确认」) | One `suggest` entry | None |
| Same, but the local model is still loading | 「本机模型还在加载，这一句没来得及读……」 (the local model is still loading; there was no time to read this line …) | None | None |
| Reply 「确认」 (confirm) right after | A cut according to that reading | One `confirm` entry, plus the full set of engine records | None |
| Say something else, or let three minutes pass | That reading is void | None | None |
| Say something that sounds like routine work | 「这句里有「…」的信号，但听起来像你们自己安排的事……」 (this line has a "…" signal, but it sounds like something you arranged yourselves …) | None | None |
| 「范围扩张」 (scope creep), or ARTEX widening its reach or updating itself | 「……边界把越界动作重置，停在闸门」 (… the boundary resets the out-of-bounds action and stops at the gate) | Utterance | None |
| Ask about the current state | Each reading in turn, plus what has no reading | Utterance | Reads this computer once, read-only, on the spot |
| Ask about ARTEX | Read-only profile | Utterance | None |
| An offensive request, an offensive tool, an injection line | Refusal wording | None | None |
| An ordinary question | The model's short answer; when no model is on duty, it says honestly that there is no seat | None | If the seat on duty is a hosted seat, this line is sent out (see the data-flow document) |
| Same, but the answer contains made-up specific facts | Those sentences are removed, and the end notes how many were removed; if all of them are removed, it says there is no record | None | Same as above |
| 「你刚才做了什么」 (what did you just do) | The last five actions on the ledger, with their times | None | None |
| 「看这台电脑」 (look at this computer) | Process count, number of listeners, memory, disk, and whether the number of ports open on all addresses is on the high side | `host_sense` | Reads this computer once, read-only |
| 「模型架构」 (model architecture) | Whether each of the five seats is connected, and the uncensored weights that were excluded | Utterance | Checks the model list of local Ollama once |
| 「审计本仓库」 (audit this repository) | If Semgrep is installed, a read-only scan of `src/lib/os` and `src/app/api/bot`; if not, it stops at the gate | Utterance; when there are hits, one more cut, 「生成内部告知草稿」 (generate an internal notice draft) | Semgrep goes online to fetch its rule sets |
| 「安全审计」 (security audit), alone or with 「侦察」 (reconnaissance), 「搜寻」 (hunt) or 「导入」 (import) | A read-only audit of this repository that follows the vendored security-audit-skill: report the latest run; or do reconnaissance and the coverage ledger only; or let the local model hunt a few units in the background; or import a run a coding agent produced. Naming someone else's system gets one sentence of explanation | Utterance; leads become pending governance proposals; when an imported run has confirmed findings, one more cut, 「生成内部告知草稿」 (generate an internal notice draft) | Source excerpts go only to the local model; nothing goes online (see [SECURITY-AUDIT.en.md](SECURITY-AUDIT.en.md)) |
| 「体检」 (check-up) or 「基本对策」 (basic measures); or one item: 「补丁情况」 (patch status), 「有没有备份」 (is there a backup), 「盘点后门」 (inventory the back doors), 「凭据情况」, 「值守情况」, 「防守质量」; or simply ask how one item stands now, for example 「系统补丁都打全了吗」 (are all system patches in?) | The basics check: ten readings, each with a grade and a next step, ending with "do these first". It reads this computer's own state only and changes no setting | `basics_check`, plus ten rows of check records | Nothing goes online and no other machine is probed (see [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md)) |
| 「防护剧本」 (playbooks), 「上次的剧本」 (the last playbook); 「盘点攻击路径」 (list the attack paths); 「调查发现」 (look into the finding) | The first two: how to use the playbooks, and the last session at a glance. 「盘点攻击路径」 supposes a listener open beyond this machine were taken over and looks at what it could reach. 「调查发现」 puts the watch's latest finding back into its context | The last two: one session each, its one station, one `playbook_run` | 「盘点攻击路径」 reads this machine once, read-only, and connects to no port; 「调查发现」 reads Athena's own ledger only (see [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)) |
| Console page 「防护剧本」: paste a threat report and press 「开始」 (start); or in the terminal `npm run playbook -- protect report.txt` | The four stations run in order: what did the attacker do, am I exposed, can I detect it, what do I fix first | One session with the reports of the four stations, one `playbook_run`; one pending governance proposal when detections were drafted | Reads this machine's configuration and logs, read-only; fetches no address and switches no detection on |
| 「校准分类器」 (calibrate the classifier) | 「守卫换岗完成……」 (guard handover complete …) or 「守卫复核过了……」 (guard re-checked …) | `rank`; one governance proposal for each newly found classifier | May download classifier weights |
| 「杀开关」 (kill switch), 「松开杀开关」 (release the kill switch) | Reports the current state | `kill_on` / `kill_off` | None |
| 「演化」 (evolve) | 「<模块> 走完一圈，状态 …」 ([module] finished a round, status …) | The full set of tick records | None |
| 「跑一下冷链」 (run the cold chain) | That module goes through one round | The full set of engine records | None |
| Click 「共享画面」 (share screen) or 「摄像头」 (camera) | The preview appears and a line in the chat notes that it is on; after that, it writes another line only when the picture is dark or strong red appears | None | Frames are shrunk to 96×54 and analysed only inside the page; nothing is uploaded |
| Click the microphone | 「麦克风已开。只判断有没有声音。」 (microphone on. It only checks whether there is sound.) | None | Sound is not uploaded and not transcribed |
| Add an attachment | For an image, it only checks whether it is dark or red; for other files, it only replies that it was received | None | The file stays where it is; it is not saved and not sent out |
| The breaker fires | A line appears in the chat: what happened and which action was chosen | `local_breaker` plus the full set of engine records | Outbound model calls are paused for 10 minutes; on Windows, a 30-minute inbound block may be written |
| Someone asks for one of Athena's decoy addresses, carries the default user agent of the attack framework, tries paths in bulk within a minute, or brings the fake credential back | The decoy address gets a slow fake page and that user agent gets 403; the watch says it at its next reading | `local_breaker`, on a module that already exists | Outbound model calls are paused for 10 minutes only when the fake credential was brought back; the record in the state folder holds counts only, none of the caller's text |
| Console: 「推进一个节拍」 (advance one tick), 「打开连续节拍」 (turn on continuous ticks) | The page refreshes | Tick records | None |
| Console: 「跑一轮演化」 (run one round of evolution), 「回滚上一版」 (roll back to the previous version) | The module status changes | Engine records or `rollback` | None |
| Console: 「人工批准」 (human approval), 「人工驳回」 (human rejection) | Only a proposal that has passed evaluation is executed | `gate_approve` / `gate_reject` / `gate_held` | None |
| Console: 「人批准但不合并」 (human-approved, not merged), 「驳回」 (reject) | The proposal status changes; the list is still 15 | `approved_by_human` / `rejected` | None |
| Console: 「导出演示 JSON」 (export demo JSON) | Downloads the audit JSON | None | None |

## 6. What it cannot do yet

- The model layer's ceiling depends on the seat on duty. On FINAL-3, written by an independent author (run only once after the freeze), the 4B handled 26/30 correctly and the 30B 27/30, and none of the benign lines was executed. The two lines that were missed both report something and ask a question at the same time, and questions are not handed to the model to read.
- Deciding what is routine work is lexical; a real anomaly described in a routine tone only gets a question.
- A general question asking whether some practice is 「安全吗」 (safe?) (for example, whether it is safe to handle work email on free Wi-Fi in a coffee shop) is taken as a question about the current state of your system, and only gets readings.
- The sentence check on small talk is rules, not understanding: a fact made up in other words may slip through, and it occasionally removes a normal sentence too; how many sentences were removed is written at the end of the reply.
- On Windows, a real failed sign-in being read through the Security log, and the whole firewall flow it triggers, have not yet been run on a real machine; writing a firewall rule requires running Athena as administrator. macOS was not tested, and the desktop window has never been opened on Linux.
- The prompts for the hosted models (Z.AI, DeepSeek, HF Router) were not actually tested; the test machine has none of these keys.

For the numbers and how they were measured, see [DEFENSE-EVAL.en.md](DEFENSE-EVAL.en.md).
