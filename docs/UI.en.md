# Athena interface guide (2026-11-14)

[中文](UI.zh.md) · English · [日本語](UI.ja.md)

Athena has two interfaces: the **chat interface** on the home page `/` (个人 Bot, the personal Bot), and the **console** starting at `/os` (the back office for reading the ledger). The desktop shell only puts the chat interface into a window. For how it works, see [HANDBOOK.en.md](HANDBOOK.en.md).

## 1. Chat interface `/`

```text
┌────────────────────┬────────────────────────────────────────────────────────────────┐
│ [搜索] [新建 Bot]  │                           ●  Athena                            │ ← avatar and name
│                    │  本机断路 · 失败登录 0/分 · 新任务 0 · 新启动项 0 · 新凭据 0   │ ← first status line
│ ● Athena        ×  │  模型栈在岗：Qwen3 本机轻量。执行器仍是 15 个。……              │ ← second status line
│   last line…       │ ─────────────────────────────────────────────────────────────  │
│                    │                                             ┌───────────────┐  │
│ ● 新 Bot        ×  │                                             │ what you said │  │
│   …                │  ┌──────────────────────────────┐           └───────────────┘  │
│                    │  │ Athena's reply               │                              │
│                    │  └──────────────────────────────┘                              │ ← chat area, scrolls on its own
│                    │  ┌ 你想先做哪一件？ ────────────┐                              │
│                    │  │ A 查这台电脑   B 共享画面    │                              │
│                    │  │ C 演化防守     D 先聊聊      │                              │
│                    │  └──────────────────────────────┘                              │
│                    │ ─────────────────────────────────────────────────────────────  │
│                    │  [screen or camera preview, shown only when on]                │
│                    │  [+]  发消息 ……………………………………………………                [mic] [send]  │ ← input bar, fixed at the bottom
└────────────────────┴────────────────────────────────────────────────────────────────┘
```

The whole interface stays inside the window: the title, the two status lines and the input bar stay put, and only the chat area in the middle scrolls.

### 1.1 Left column: conversations

| Element | What it does |
| --- | --- |
| Search box | Filters the conversations in the left column by name |
| 新建 Bot (new Bot) | Adds a conversation, named 「新 Bot」 (new Bot), 「新 Bot 2」 (new Bot 2), … in turn |
| Conversation entry | Avatar, name, and a preview of the last line (cut short if it is too long). Click it to switch to it |
| × | Deletes this conversation. When the last one is deleted, a new 「Athena」 appears automatically |

Conversations are kept in the local storage of this browser or desktop shell (key `athena-bots-v1`), and each conversation keeps its most recent 80 messages. In a different browser you will not see them. All conversations share the same back end and the same ledger.

### 1.2 Title and the two status lines

**The color of the avatar shows the result of this turn**:

| Color | Meaning | When it appears |
| --- | --- | --- |
| Grayish white | Normal | Small talk and explanatory replies |
| Green | Watching, handled | A cut was made, the current state was answered, this computer was read, the model stack was listed |
| Amber | Stopped | A refusal, stopped at the gate, waiting for your confirmation, this computer could not be read |
| Red | Kill switch pressed | While the kill switch is pressed |
| Pulsing | Thinking | While waiting for a reply |

You can click the name and edit it directly, up to 24 characters.

**The first status line shows the local breaker's readings**, updated every 20 seconds:

| What you see | Meaning |
| --- | --- |
| `本机断路 · 失败登录 0/分 · 新任务 0 · 新启动项 0 · 新凭据 0` (local breaker · failed sign-ins 0/min · new tasks 0 · new autostart entries 0 · new credentials 0) | All four were read, and all are 0 |
| `失败登录 12/分` (failed sign-ins 12/min) | 12 failed sign-ins in the last minute; it fires at 8 |
| `失败登录读不到` (failed sign-ins unreadable) | No permission to read the authentication log |
| `计划任务读不到` (scheduled tasks unreadable), `启动项读不到` (autostart entries unreadable), `账户读不到` (accounts unreadable) | That item could not be read |
| `这台系统没有本机读数` (this system has no local readings) | There is no breaker on this operating system |
| `对外调用已停` (outbound calls stopped) added at the end | The breaker has just fired; hosted models are not asked for ten minutes |
| `本机断路器这一轮没有读到。` (the local breaker got no reading this round.) | This request failed; it reads again next round |

**The second status line shows the model stack**:

| What you see | Meaning |
| --- | --- |
| `模型栈在岗：Qwen3 本机轻量。执行器仍是 15 个。` (model stack on duty: Qwen3, local light. Still 15 actuators.) | Lists the seats that can answer right now |
| `已排除 2 个未审查权重。` (2 uncensored weights excluded.) added at the end | There are two excluded models on this computer; they are not used to answer |
| `模型栈还没有可回答的座位。断路器和十五个动作仍在本机。` (the model stack has no seat that can answer yet. The breaker and the fifteen actions are still on this computer.) | No model is on duty; the rules and the breaker work as usual |

When the page has just opened and nothing has been read yet, both lines show fixed placeholder text.

### 1.3 The four options in a new conversation

| Option | Same as saying | What happens |
| --- | --- | --- |
| A 查这台电脑 (check this computer) | 「查一下我的pc」 (check my pc) | Reads this computer once, read-only: process count, listening ports, memory, disk |
| B 共享画面 (share screen) | — | Turns on screen sharing (see 1.6) |
| C 演化防守 (evolve the defense) | 「演化」 (evolve) | Advances one tick: whichever of the twenty-two modules is next goes through one round |
| D 先聊聊 (just chat first) | 「你好」 (hello) | Replies 「我在。」 (I'm here.) |

Once you pick any of them or type a line yourself, this card folds away.

### 1.4 Input bar

- The input box is in the middle; press Enter or click the arrow on the right to send. Nothing can be sent while it is empty or while a reply is pending.
- While waiting for a reply, a 「…」 appears in the chat area. If no reply arrives within 45 seconds, it shows 「这一轮没有返回。直接说对方这一手。」 (nothing came back this turn. Just state the opponent's move.)
- Your lines are on the right (gray background) and Athena's replies on the left (white background). Line breaks in replies are kept.
- If the model's reply contains specific claims that no reading supports, those sentences are removed, and one more line appears at the end: 「（删掉了 N 句没有读数或记录支撑的话。）」 (removed N sentences that no reading or record supports.)
- The interface, the buttons and Athena's own words are in Chinese only. You can type in Chinese, English or Japanese: the rules mainly recognise Chinese, and some English too; for Japanese and most English statements, the local model gives a reading (this needs a local model to be installed). To confirm, you can reply 「确认」 (confirm), 「確認」, 「はい」, 「yes」 or 「ok」.

For what you can say and what you get back, see sections 3 and 5 of the handbook. The most common ones:

| You say | You get |
| --- | --- |
| Something you see on your own side, for example 「财务邮箱多了一条自动转发到外部地址的规则」 (the finance mailbox has a new rule that auto-forwards to an external address) | A cut, with a note that it is recorded on the demo ledger |
| Something the rules do not recognise, for example 「客服接到电话，对方自称银行，要验证码」 (customer service got a call from someone claiming to be the bank, asking for a verification code) | A proposed reading, waiting for you to reply 「确认」 (confirm) |
| Same, but the local model has just been woken up and is still loading | 「本机模型还在加载，这一句没来得及读……」 (the local model is still loading; there was no time to read this line …); wait a few seconds and say it again |
| 「现在有多少条告警？」 (how many alerts are there now?) | Each reading in turn, and what has no reading |
| 「模型架构」 (model architecture) | The real state of the five seats |
| 「介绍一下 ARTEX 对手画像」 (introduce the ARTEX adversary profile) | The read-only adversary profile |
| 「杀开关」 (kill switch) / 「松开杀开关」 (release the kill switch) | Pressed or released |

### 1.5 The plus menu

| Menu item | What it does |
| --- | --- |
| 新建 Bot (new Bot) | Same as the button in the left column |
| 添加附件 (add attachment) | You can pick an image, or a `.txt`, `.md`, `.log` or `.json` file. An image is only checked, inside the page, for whether it is dark or red; for other files it only replies that it was received. The file stays where it is; it is not saved and not uploaded |
| 教它做一项任务 (teach it a task) | Only changes the hint in the input box to 「描述一项防守任务」 (describe a defensive task). It does not add any tool or action |
| 共享画面 (share screen) | Turns screen sharing on or off |
| 摄像头 (camera) | Turns the camera on or off |
| 允许看本机端口 (allow viewing local ports) / 已允许看本机端口 (viewing local ports allowed) | Authorises host sensing in advance. Saying 「看这台电脑」 (look at this computer) also counts as authorisation |
| 控制面 (control plane) | Goes to `/os`. This item is not shown in the desktop shell |

### 1.6 Screen, camera, microphone

All three turn on only when you click them, and stop when you turn them off.

- **Screen sharing / camera**: a small preview appears above the input bar. Every 2.5 seconds the page shrinks the current frame to a 96×54 thumbnail and computes only three numbers: average brightness, the share of strong red, and the difference from the previous frame. The result is shown under the preview: `正常` (normal), `偏暗` (dark), `有醒目的红` (strong red), `在动` (moving). Only when it is dark or red twice in a row does it write a line into the chat. Frames do not leave the page, and no text is recognised.
- If the picture cuts out right after it opens, you are told to allow it in the system privacy settings.
- **Microphone**: only the volume is computed. The first time it hears sound, it writes 「麦克风里有声音。声音不上传，也不转成文字。」 (there is sound on the microphone. Sound is not uploaded and not turned into text.)

## 2. Console `/os`

The console is for people who want to read the ledger. All of its data is demo data.

```text
┌──────────────────────┬────────────────────────────────────────────────────────────┐
│ Athena OS            │ 适应度 = 对手成本 − 业务损失 − 4×物理风险     [按下杀开关] │
│ 封闭执行器 15        │ 32   成本 48 · 业务 10/24 · 物理 1.5/5 · 节拍 0            │
│                      │ ─────────────────────────────────────────────────────────  │
│ 个人 Bot             │                                                            │
│ 项目介绍             │   contents of the current page                             │
│ 概览                 │                                                            │
│ 防守架构             │                                                            │
│ SWOT                 │                                                            │
│ 上市缺口             │                                                            │
│ 22 modules…  status  │                                                            │
│ 审计账本             │                                                            │
└──────────────────────┴────────────────────────────────────────────────────────────┘
```

The top bar always shows the fitness formula and its current value, attacker cost, business loss and its budget, physical risk and its budget, the tick count, and the kill switch button. While the kill switch is pressed, a red banner appears under the top bar. The button that presses it is a plain form posted to a route that is never counted: it works before the page's script has loaded and however many other requests are coming in. The button that presses it is a plain form posted to a route that is never counted: it works before the page's script has loaded and however many other requests are coming in. The button that presses it is a plain form posted to a route that is never counted: it works before the page's script has loaded and however many other requests are coming in. The button that presses it is a plain form posted to a route that is never counted: it works before the page's script has loaded and however many other requests are coming in. The button that presses it is a plain form posted to a route that is never counted: it works before the page's script has loaded and however many other requests are coming in.

| Page | Address | Contents and buttons |
| --- | --- | --- |
| 控制面 (control plane) | `/os` | 「推进一个节拍」 (advance one tick); 「打开连续节拍」 (turn on continuous ticks), one every 4 seconds; the number of active antibodies and of pending governance proposals; cards for the seven kernel modules and the fifteen product modules; the pending governance list, each item with 「人批准但不合并」 (human-approved, not merged) and 「驳回」 (reject); the last eight audit entries |
| Module page | `/modules/<slug>` | The module's scenario description; two lists, 「代理可以自动改」 (the agent may change this automatically) and 「必须停下来问人」 (must stop and ask a person); four buttons: 「跑一轮演化」 (run one round of evolution), 「回滚上一版」 (roll back to the previous version), 「人工批准」 (human approval), 「人工驳回」 (human rejection); the five-step pipeline (observe, infer, propose, evaluate, promote or gate); the demo domain state; the frozen holdout; this module's antibody versions; the module audit |
| 审计账本 (audit ledger) | `/audit` | The last 200 audit entries; 「导出演示 JSON」 (export demo JSON) |
| 安全审计 (security audit) | `/security-audit` | Read-only. The latest run's state, confirmed findings, leads that need validation, what each blocked unit is missing, and a few earlier runs. Audits are started from the chat or the terminal (see [SECURITY-AUDIT.en.md](SECURITY-AUDIT.en.md)) |
| 基本功体检 (basics check) | `/basics` | Read-only. The ten items and grades of the latest check, the listening ports ranked by priority, and the ledger backups. Checks are started from the chat or the terminal (see [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md)) |
| 概览 (overview) | `/overview` | A short explanation for reviewers, in Chinese and English |
| 防守架构 (defense architecture) | `/architecture` | An architecture explanation; three buttons use demo telemetry to show how the three shapes 「节奏过稳」 (cadence too regular), 「工具调用突发」 (tool-call burst) and 「范围扩张」 (scope creep) are classified; they only classify and execute nothing |
| SWOT | `/swot` | Strengths, weaknesses, opportunities, threats, with links to vendor pages |
| 上市缺口 (listing gaps) | `/roadmap` | What is still missing for a public-company-grade platform |
| 项目介绍 (project introduction) | `/lp/zh`, `/lp/en`, `/lp/ja` | Introduction pages in three languages |

The status words next to the modules in the left column:

| Status | Meaning |
| --- | --- |
| 待运行 (not yet run) | Has not run yet |
| 已晋升 (promoted) | The latest round's action passed evaluation and was recorded as an antibody version |
| 等人 (waiting for a person) | Stopped at the human gate |
| 未通过 (not passed) | Failed evaluation, or was rejected by a person |
| 已阻断 (blocked) | Ran while the kill switch was pressed |
| 已回滚 (rolled back) | Went back to the previous version |

「人工批准」 (human approval) only works on proposals that have already passed evaluation but that the agent may not merge by itself; for a proposal that failed evaluation, approving it does not execute it either. 「人批准但不合并」 (human-approved, not merged) records the authority; the actuator list is still 15.

## 3. Desktop shell

`npm run bot` opens a 1080×760 window (minimum 760×560) that contains the chat interface.

- On launch it first checks whether what is running on the local port is Athena: if it is, it uses it directly; if nothing is running, it starts the server itself; if it is another program, it shows a notice page telling you to change the port with `ATHENA_PORT`.
- There is an icon in the system tray; its menu has 「打开 Athena」 (open Athena) and 「退出」 (quit).
- When you share the screen, no system picker pops up; instead, the plus menu lists the names of the screens and windows for you to click.
- The window is only allowed to use the camera, the microphone and screen sharing; the page cannot open new windows and cannot access Node.
- The 「控制面」 (control plane) entry is not visible in the desktop shell; the console can still be opened in a browser.
- If it started the server itself, the server is stopped together with the window when you close it (on Windows, the whole process tree is stopped); a server you started separately is not affected. It waits up to 60 seconds for the server to start.
- The environment variable `ATHENA_USER_DATA` can give the desktop shell a separate configuration folder, so that a second copy of Athena can run on the same computer.
- All of the above was actually verified on Windows 11 with Electron 44.7.2: starting the server itself, reusing a server that is already running, showing the notice page when the port is taken, and stopping the server after the window is closed; the page has no `require` and no `process`, `window.open` is refused, the notification permission is refused, and the list of screens can be fetched.
