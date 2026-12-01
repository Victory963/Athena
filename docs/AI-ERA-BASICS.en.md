# The basics in the age of AI attacks: research, and what Athena now does about it (2026-11-16)

[中文](AI-ERA-BASICS.zh.md) · English · [日本語](AI-ERA-BASICS.ja.md)

This page does two things. First, it checks every topic of a Toyo Keizai Online report published on 16 November 2026: "AIは「システムの裏口」を狙う…日銀とOpenAIが語る《サイバー攻撃対策基本編》攻撃検証用のAIは"課題の95%"を完遂" (AI goes for the back door of your systems: the Bank of Japan and OpenAI on the basics of cyber defence), by Toru Ishii, [syndicated on MSN](https://www.msn.com/ja-jp/technology/artificial-intelligence/ai%E3%81%AF-%E3%82%B7%E3%82%B9%E3%83%86%E3%83%A0%E3%81%AE%E8%A3%8F%E5%8F%A3-%E3%82%92%E7%8B%99%E3%81%86-%E6%97%A5%E9%8A%80%E3%81%A8openai%E3%81%8C%E8%AA%9E%E3%82%8B-%E3%82%B5%E3%82%A4%E3%83%90%E3%83%BC%E6%94%BB%E6%92%83%E5%AF%BE%E7%AD%96%E5%9F%BA%E6%9C%AC%E7%B7%A8-%E6%94%BB%E6%92%83%E6%A4%9C%E8%A8%BC%E7%94%A8%E3%81%AEai%E3%81%AF-%E8%AA%B2%E9%A1%8C%E3%81%AE95-%E3%82%92%E5%AE%8C%E9%81%82/ar-AA2huQ6A). Second, it explains what Athena gained for those topics, how it works, and how it was tested.

The article has one conclusion: attackers already use AI, so defenders must get the basics right before they reach for AI to find flaws. What Athena gained this time is the basics. No action was added, and the fifteen signed actions are unchanged. No offensive tool was brought in. Athena does not probe other machines.

If you only want to use it, go to "How to use it" in section 4 and the deployment guides in section 12.

## 1. What the article says

- From late September to early October, several South Korean banks were attacked, and about 25,000 customers of Shinhan Bank had their information stolen. CrowdStrike thinks the attacker was probably one person, using an AI penetration-testing tool anyone can download together with a conversational AI.
- On 23 October, Kyosuke Shiotani of the Bank of Japan said at Security Days Fall 2026 that AI goes after "back doors and windows that the people in charge do not watch closely". With AI agents, one person can attack dozens of companies at once, each in a different way.
- The places at risk are the ones where patching gets postponed: software for dealing with agencies, VPN devices, application sites for loans and account opening, development environments. Smartphone apps are an entrance too. In a ransomware case, even the backups kept online were encrypted.
- OpenAI's answer is "fight AI with AI": GPT-5.6-Cyber, tuned for attack verification, is given only to vetted defenders.
- The two speakers agree: basic measures come first. They differ only on order. Without the basics, an AI check buries you under the weaknesses it finds all at once.

## 2. Research: every topic, checked

Every item says what kind of source it rests on. "Primary, read" means we opened and read the publisher's own text. "Secondary" means an established news outlet or vendor reporting it. Where something could not be verified, the page says so. Research date: 2026-11-16.

### 2.1 The South Korean bank incidents

| Fact | Source |
| --- | --- |
| Shinhan Bank confirmed the breach on 30 September and disclosed it on 1 October: about 25,000 customers. Names, phone numbers, annual income and loan limits leaked. The system was not internet banking. It was **a mobile inquiry service that outside loan agents use to check loan progress** | Secondary: Korea Herald, Korea Times (2 October) |
| KB Kookmin Bank: 119 people, through **a mobile support system used by employees**. Hana Bank: 89 people, through **a sales-support system** that is "separate from internet and mobile banking transaction systems". BNK Busan Bank: 11 outsourced workers | Same |
| Reuters, 8 October: at least nine South Korean banks have disclosed attacks or been reported as targets since late September | Secondary: syndicated Reuters copy |
| CrowdStrike's report of 7 October is titled "Unknown Threat Actor Uses AI-Driven ARTEX to Target South Korean Finance". The tool is **ARTEX**, "a recently released open-source agentic penetration testing tool". With moderate confidence the report assesses the actor is likely a Chinese speaker and financially motivated | Primary, read (page text recovered from an earlier fetch) |
| South Korea's Financial Services Commission called an emergency meeting of the whole sector on 4 October and required: find **every externally exposed IT asset and service** and re-check it; **block all external access in principle**, with minimal rights where access is unavoidable; share attack sources and methods quickly | The primary text, read as a full repost by a small outlet; the official page timed out |
| The FBI issued a notice about ARTEX on 13 November: it "enables threat actors with minimal technical expertise to conduct complex, multi-target operations simultaneously", and some intrusions went from targeting to privileged access in under three hours. Most exposed are **overlooked systems**: partner portals, employee applications, legacy services, third-party integrations. Advice includes inventorying internet-facing applications and rate-limiting sensitive interfaces | Secondary: BleepingComputer (15 November); the FBI's own document could not be opened |

Where the sources differ from the article:

- The article says CrowdStrike thinks it was "probably one person". That is how Reuters put it, quoting a CrowdStrike executive saying this "allows one human to target many customers in a very short period of time". CrowdStrike's own report does not state how many operators there were.
- The article says "conversational AI". The reports name more than a chatbot: a coding agent and several large models.

What this means for Athena: ARTEX is the framework Athena already has an adversary profile for (see [ADVERSARY-ARTEX.en.md](ADVERSARY-ARTEX.en.md)). The profile is about recognising it. The basics on this page are about closing the doors and windows before it arrives.

### 2.2 The Bank of Japan talk

- Session: Security Days Fall 2026, Tokyo, 23 October, 12:45–13:15, titled "AI悪用リスクに備える：進化するサイバー脅威と金融機関に求められるサイバーセキュリティ" (Preparing for the risk of AI misuse). The speaker is a Counsellor and Senior Examiner (systems and business continuity) of the Bank of Japan's Financial System and Bank Examination Department. Source: the organiser's session list, confirmed by search results. No public copy of the slides was found; what follows comes from the photographs and text of the report.
- Picking the "priority systems": in the short-term response, use two axes, **impact × likelihood of attack**, to decide which systems to deal with first. Systems that are not open to the public, such as those for employees, are targets too.
- Smartphone apps: attackers analyse an app with AI, take out the credentials it uses to talk to the server, and send commands to the server directly, past the app. The countermeasures are to **limit the number of requests** and to manage the **privileges and validity period** of credentials strictly. A notice from Japan's Cabinet Secretariat on 5 November calls this pattern A2B (App-to-Backend) and gives the countermeasures in more detail (see 2.4).
- The ransomware case: a contractor's administrator account leaked, multi-factor authentication had not been applied, EDR and 24-hour monitoring were partly missing, and part of the backups kept online were encrypted too. The countermeasures are **backups separated from the network**, **deleting customer information past its retention period**, and **multi-factor authentication**. The report does not name the logistics company, and we could not identify it.

### 2.3 The nine measures of the Financial Services Agency and the Bank of Japan, 22 May

This is the original of "asked financial institutions for nine measures". The document is "フロンティアAIによる脅威変化を踏まえた金融機関等の短期的な対応" (Short-Term Measures for Financial Institutions in Response to Changes in Threat Posed by Frontier AI), dated 22 May 2026, signed jointly by four director-general-level officials of the Financial Services Agency and an Executive Director of the Bank of Japan, and addressed to the representatives of the relevant business operators. The timeframe is in a footnote: "approximately one month as a general guideline". Primary, read (the Agency's Japanese original and the Bank's English version).

| # | Heading in the English version | In short |
| --- | --- | --- |
| (1) | Positioning the Measure to Frontier AI as a Management Priority | A matter for top management, not only for IT |
| (2) | Identification of Priority Services and IT Systems | Decide which services and systems come first; externally accessible systems supporting critical services lead |
| (3) | Resolution of Technical Debt in Identified Assets | Pay the technical debt first: close unnecessary ports, remove redundant privileged accounts, apply outstanding patches, replace end-of-support products |
| (4) | Securing Personnel for Patching | More people for patching and for triage |
| (5) | Verification of Vendor Maintenance Contracts | Check that maintenance contracts cover patching, nights and holidays included |
| (6) | Adopting a Risk-Based Approach to Patching | Order patching by risk: impact and likelihood of exploitation; low-scoring vulnerabilities are exploited too |
| (7) | Strengthening Measures Beyond Patching | Defences other than patches: virtual patching, bot mitigation, network segmentation, multi-factor authentication for privileged accounts, EDR |
| (8) | Preparation for the Disruption of Priority Services and IT Systems | Prepare for suspension: keep "proactive suspension" as a contingency, with criteria and procedures set in advance |
| (9) | Maintaining and Strengthening External Collaboration | Keep up and strengthen collaboration and information sharing |

The document also cites the UK AI Security Institute: it has not yet been established that frontier AI can successfully attack well-defended IT systems. So "steadily implement fundamental cybersecurity measures" stays first.

### 2.4 The Japanese government package, Project YATA-Shield

- Official title: "AI 性能の高度化を踏まえたサイバーセキュリティ対策の強化について ～Project YATA-Shield～", 18 May 2026, issued in the names of 14 bodies led by the National Cybersecurity Office. It is a set of government measures plus three notices, not a law or a standard. YATA stands for "Yielding Advanced Threat Awareness with AI". Primary, read.
- The trigger the document names is the frontier models, beginning with Claude Mythos Preview, which Anthropic announced on 7 April.
- The basics listed in the notice to critical-infrastructure operators: asset management, risk assessment, vulnerability management, account management with authentication and access control, **backups**, monitoring and analysis, business-continuity planning, incident response and recovery, supply-chain risk.
- Two later notices match the article's topics directly (primary, read):
  - 9 October: do not postpone patching, "including internal servers that are not exposed to the internet"; stop or delete unused systems and functions and disable unneeded ports; multi-factor authentication; **delete data whose purpose is finished**; protect backup data as well.
  - 5 November (web sites and mobile apps): do **not put API keys, tokens, private keys or database connection information into source code or app packages**; keep them on the server; give credentials the minimum privilege, **a validity period and regular rotation**; run **secret scanning** at commit time and in CI; apply **rate limiting** to interfaces. It also asks whether admin screens, debug endpoints and **development and test environments** can be reached from outside. On results from AI assessment: "check the basis and validity, and have a person confirm the final decision".
- Five actions for individuals: strong passwords with multi-factor authentication; do not click carelessly; turn on login and payment notifications; **update the system, browser, apps and router firmware**; ask a consultation desk when in doubt.

### 2.5 Anthropic's Claude Mythos Preview

- On 7 April Anthropic published "Assessing Claude Mythos Preview's cybersecurity capabilities" and said it does not plan to make the model generally available, offering it only through Project Glasswing to defenders in critical industries. Primary, read. The date matches the article.
- Progress update of 22 May: about 50 partners used it to find more than 10,000 high- or critical-severity vulnerabilities; the limit became "how quickly we can verify, disclose, and patch"; of 1,752 high or critical findings reviewed by people, 90.6% were real. Primary, read.
- On 7 October Glasswing was folded into a three-tier Cyber Verification Program (defence, red team, specialised). Secondary: SecurityWeek; the official help page was read.

What this means for Athena: fixing cannot keep up with finding, and both sides say so. That is why a short list of what to fix first matters more than a list that only grows.

### 2.6 OpenAI's Daybreak, GPT-5.6-Cyber and the three metrics

OpenAI's own pages refused automated fetching during this research, so most of this section rests on secondary sources, marked one by one.

| The article says | What we could confirm |
| --- | --- |
| Sophos uses it to investigate attacks, and the average response time for AI-handled cases fell from about 38 minutes to 89 seconds | OpenAI's own customer story has these numbers (9 October) and adds that 52% of cases were resolved end to end by AI within boundaries set by analysts. This is the vendor's own account; several reports point out that 89 seconds is the average for the AI-handled cases only |
| On 3 September a 1 billion dollar usage subsidy was announced for regional banks, water, power and municipalities | Secondary: Help Net Security (4 September). The subsidy is credit against OpenAI's own products; it starts in the United States and is to "extend to partner countries within weeks". Whether Japan is included was not found, as in the article |
| Three internal "Defense Factory" metrics: 0.81% false positives after dynamic verification, 90.6% acceptance by the assignee, 0.53% of fixes reverted | The same numbers were found only in one third-party analysis; they could not be matched to OpenAI's own text |
| GPT-5.6-Cyber completes 95% of advanced cybersecurity tasks; the ordinary model with safeguards on completes 1.5% | Secondary reports only; the original could not be opened |
| Daybreak has two tiers, Blue and Red; Codex Security Cloud includes Blue by default from 29 September | Secondary reports agree; the original could not be opened |

### 2.7 Thresholds in official guidance that software can check

- On 10 June the US agency CISA issued BOD 26-04, "Prioritizing Security Updates Based on Risk". It replaced the two older directives ("fix known-exploited vulnerabilities within two weeks" and "critical in 15 days, high in 30"). The new rule sets the deadline from four factors: whether the asset is publicly exposed, whether the vulnerability is in the Known Exploited Vulnerabilities catalogue, whether exploitation can be automated, and the technical impact. Deadlines run from 3 to 60 days. The directive's text is primary and was read; its table of timelines is an image we could not read, so the tiers come from two vendors' matching accounts (14 days for most known-exploited vulnerabilities, 60 days at the longest).
- CISA's BOD 23-01 asks federal agencies to run automated asset discovery every 7 days.
- These are requirements for agencies, not rules for individuals. Athena borrows the numbers as reference lines for its grades and says where they come from.

## 3. From topics to features

### 3.1 The article's topics

| Topic in the article | Athena's answer | What it does not do |
| --- | --- | --- |
| AI goes for back doors and windows nobody watches | **Back-door inventory**: lists this computer's own listening ports and process names, sorts them into remote access, file sharing, databases, admin interfaces, model servers, development servers and so on, and ranks them by "impact × reach" | Connects to no port, probes no other machine, reads no firewall rule |
| The places where patching is postponed fail first | **Patch reading**: updates waiting, when the last update was installed, how long updates have waited, whether automatic updates are on | No network check, nothing installed |
| Credentials inside an app can be taken out; limit requests, manage privilege and lifetime | **Credential check**: keys stay on the server, are not in the page, cannot be read by other accounts, were changed within ninety days, and no key-shaped string sits in the source. **Request limits**: over the limit returns 429 | It cannot see what the provider lets the key do; it reminds you to check that in the provider's console |
| The backups kept online were encrypted too | **Ledger backup**: consistent snapshot, sha256 manifest, restore drill, optional encryption; it points out "backup and ledger on the same disk" and "the backup drive is still plugged in" | Backs up Athena's own ledger only, not your whole computer |
| Delete data past its retention period | **Retention reading**: counts records past the period; deleting needs an explicit confirmation in the terminal | No automatic deletion |
| An administrator account leaked and there was no multi-factor authentication | **Remote-login reading**: whether a password alone opens SSH, whether Remote Desktop is listening | It attempts no login anywhere |
| No EDR, no 24-hour monitoring | **Headless watch**: the server reads the local breaker once a minute by itself; a **coverage record** by the hour; **canary files** reported at once when rewritten, deleted or renamed | Canary files are a tripwire; they stop nothing |
| One person hitting dozens at once | The telemetry rule `campaign-many-at-once`: when you report "several of our entry points touched at the same time", Athena recognises it and lands on the existing cut "rotate non-human identities" | No new action |
| The first AI check surfaces a mass of weaknesses | The check ends with "do these first", at most three; audit leads still become pending proposals a person decides | It does not decide for you |
| OpenAI manages quality with three numbers | **Three quality numbers**, computed from Athena's own records: refuted at verification, accepted by the owner, taken back | No rate below five samples |

### 3.2 The nine measures, on one personal computer

The nine were written for financial institutions. Some have no counterpart for an individual, and the table says so.

| # | Measure | Its counterpart in Athena |
| --- | --- | --- |
| (1) | Management priority | You are the management. The check gives you "do these first"; the decision is yours |
| (2) | Identify priority systems | The ranking of the back-door inventory |
| (3) | Resolve technical debt | Services in the inventory that are open but unused; the patch reading. Redundant privileged accounts: the local breaker reports new accounts but does not inventory existing ones |
| (4) | Personnel | No counterpart |
| (5) | Maintenance contracts | No counterpart |
| (6) | Risk-based patching | The 14-day and 60-day lines in the patch grade. Athena does not match individual vulnerability identifiers |
| (7) | Measures beyond patching | The front guard and request limits; the remote-login reading; canary files and the headless watch |
| (8) | Prepare for suspension | The existing kill switch; ledger backup and restore drill |
| (9) | External collaboration | No counterpart. Athena subscribes to no outside intelligence |

## 4. The new features

### 4.1 The ten items of the basics check

Every item is a reading, a grade (fine, watch, act, could not be read) and one next step.

| Item | What it reads | When it says "act" |
| --- | --- | --- |
| Back doors and windows | `ss -ltnp` on Linux; `Get-NetTCPConnection` with process names on Windows; UDP only for common VPN ports | Remote access, file sharing, a database or an admin interface is open to all network interfaces |
| Patches | apt's local cache and dpkg's log on Debian/Ubuntu; the installed-update history and the update agent's local cache on Windows | No update installed for two months; or security updates waiting more than 14 days |
| Credential privilege and lifetime | Key names, file mode and modification time of `.env`; key values in the build output; key-shaped strings in the source | A key is in the page or in the source; other accounts can read `.env`; `.gitignore` does not ignore it |
| Request limits | The front server's self-description | Never "act"; "watch" when no front guard is detected |
| How remote login is locked | The SSH configuration files; the Network Level Authentication switch of Windows Remote Desktop | Remote login is open to all interfaces and a password alone opens it |
| An isolated backup | The backup records in the ledger; whether the backup folder is on the ledger's disk; whether the medium is online now | No backup; none for over a month; the restore drill failed |
| Data past retention | Rows of the audit ledger and the check history older than the retention period | Never "act"; "watch" when such rows exist |
| Early sign of ransomware | Hashes of the canary files | A canary file was rewritten, deleted or renamed |
| Watch | The hourly record of readings | No reading at all in the last 24 hours |
| Three quality numbers | Audit-run records and the audit ledger | Reports the numbers only |

The numbers behind the grades: "over a month without updates" is 35 days; "act" is 60 days; security updates waiting more than 14 days; keys unchanged for 90 days; backups at 7 and 30 days. The 14 and 60 days come from the range of deadlines in CISA BOD 26-04. The rest are Athena's own choices. All sit at the top of the code and can be changed.

### 4.2 Request limits

`scripts/serve.cjs` is the one door every request uses. It already had the loopback Host guard; it now also has a sliding-window limiter (`scripts/rate-limit.cjs`):

| Class | What counts | Limit per minute |
| --- | --- | --- |
| api | Every request under `/api/` | 600 |
| write | Every state-changing request | 120 |
| sensitive | Writes to the kill switch and governance | 20 |

Over the limit returns 429, with `Retry-After` saying how many seconds to wait. A refused request does not use up a slot. Normal use stays far below: the page's watch poll is 3 requests a minute.

### 4.3 The headless watch

Before, the local breaker read the machine only while Athena's page was open. Now the server asks its own watch endpoint for a reading once a minute. That internal request carries a random token known only inside the process and does not count against the limits. Otherwise a flood of writes could push the watch out, which is exactly when the watch is needed. What the watch finds with no page open is said at the page's next poll, once. `ATHENA_HEADLESS_WATCH=0` turns it off.

### 4.4 Canary files

Athena puts two small files into every watched folder, one named to sort first (`!athena-canary-do-not-edit.docx`) and one to sort last (`~athena-canary-do-not-edit.xlsx`), remembers their sha256, and looks at them on every watch reading. A file that is rewritten, deleted or renamed while its folder is still there is a trip: the ledger gets the cut "isolate" (a line on the demo ledger; this computer is not changed), outbound model calls pause, and Athena tells you which folder to look at.

By default only Athena's own state folder is watched, which is too far from your documents. `ATHENA_CANARY_DIRS=/home/you/Documents,/home/you/Desktop` in `.env` is what makes it useful. A whole folder that cannot be reached (an unplugged drive) is not a trip.

Its limits, plainly: it sees only the folders it sits in; software that knows the names can skip it; you can trip it yourself while tidying up. It is a tripwire, not protection.

### 4.5 Ledger backup and restore drill

`npm run basics -- backup` does four things: takes a consistent snapshot with SQLite's `VACUUM INTO`; writes a manifest with the sha256 and the row count of every table; copies the snapshot to a temporary folder, opens it, runs SQLite's integrity check and compares the row counts; records one row in the ledger. With `ATHENA_BACKUP_PASSPHRASE` set, the snapshot is encrypted with scrypt and AES-256-GCM, and the plain snapshot never touches the backup medium. The newest 14 are kept; older Athena snapshots are removed, and nothing else in the folder is touched.

The backup record stays in the ledger, so after the backup drive is unplugged the check still knows when the last backup was made and whether its drill passed.

### 4.6 Two telemetry rules

- `campaign-many-at-once`: a report such as 「今天上午同一时间，我们好几个门店的 VPN 入口都出现了异常登录」 (at the same time this morning, the VPN entry points of several of our branches showed abnormal logins) lands on "rotate non-human identities". It needs three things together: simultaneity, several of your own entry points, and being touched. 「我们同时在好几个系统上做升级，一切正常」 (we are upgrading several systems at once, all fine) does not trigger it.
- 「备份被加密了，好几台服务器的文件后缀都变了」 (the backups were encrypted and file extensions changed on several servers) used to go unrecognised. It now lands on "isolate".

### 4.7 How to use it

In the chat:

| You say | What Athena does |
| --- | --- |
| 「体检」 (check-up), 「做个体检」, 「基本对策」 (basic measures) | Runs all ten items and ends with "do these first" |
| 「盘点后门」 (inventory the back doors), 「补丁情况」 (patch status), 「有没有备份」 (is there a backup), 「凭据情况」, 「值守情况」, 「防守质量」 | Answers that one item |
| 「我明天要去医院体检」 (I have a medical check-up tomorrow) | Not a command; goes to the ordinary chat |
| 「备份被加密了，好几台服务器的文件后缀都变了」 | A report, not a question about backups; handled as telemetry |

In the terminal:

```bash
npm run basics                    # the whole check
npm run basics -- item backup     # one item
npm run basics -- backup          # back up the ledger and run the restore drill
npm run basics -- verify          # run the restore drill on the newest snapshot again
npm run basics -- prune           # count records past retention; add --yes to delete
npm run basics -- canary          # look at the canary files; canary reset plants fresh ones
```

The console's left column has a new 「基本功体检」 (basics check) page at `/basics`. It is read-only and shows the latest check, the listening ports ranked by priority, and the ledger backups.

New settings in `.env` (all optional):

| Setting | Effect |
| --- | --- |
| `ATHENA_BACKUP_DIR` | Where backups go. Point it at another disk, ideally one you unplug afterwards |
| `ATHENA_BACKUP_PASSPHRASE` | Encrypts backups when set; at least 12 characters. Keep the passphrase somewhere else too |
| `ATHENA_CANARY_DIRS` | Extra folders that get canary files; comma-separated absolute paths |
| `ATHENA_RETENTION_DAYS` | How many days the audit ledger is kept; 30 to 3650, default 180 |
| `ATHENA_HEADLESS_WATCH` | Set to 0 to turn the headless watch off |

## 5. Principles

1. **Basics first, AI second.** That is the order in the Bank of Japan's and the Financial Services Agency's documents, and the order of this feature. None of the ten items uses a model.
2. **Read only yourself.** The check reads this computer's own state. The port inventory uses the system's own list and sends no packet to any port.
3. **Read only when asked by name.** The check reads ports and process names, so it runs only when you say 「体检」 or ask for an item. The headless watch does only what the local breaker already did, plus a look at Athena's own canary files.
4. **Keep counts and names only.** Processes are kept by name, never by command line. Keys are kept by name; their values are compared in memory only. What goes into the ledger is ports, kinds and day counts.
5. **Say "could not be read" when it could not.** Every item has that grade. No front guard, no apt, an unreadable configuration file: each is reported as it is, never counted as fine.
6. **Do not act for you.** The check closes no port, installs no patch, deletes no data. Deleting expired records takes `--yes` in the terminal.
7. **The list of actions does not change.** A canary trip uses the existing "isolate", and the telemetry rules land on existing modules. The fifteen signed actions did not become sixteen.

## 6. Architecture

```mermaid
flowchart TB
  subgraph door["scripts/serve.cjs: the one door every request uses"]
    host["Loopback Host guard: not a local name, 403"] --> limit["Request limits: over the limit, 429"]
    limit --> next["The Next.js app"]
    timer["The internal watch request, once a minute (carries a per-process random token, not counted)"] --> host
  end
  owner["You: say 体检 in the chat, or npm run basics in the terminal"] --> intent["parseIntent: the basics intent"]
  intent --> run["runBasics: ten readings"]
  run --> host2["This machine, read-only: listening ports, patches, SSH configuration, .env, build output"]
  run --> ledger[("SQLite ledger: PostureCheck, BackupRecord, AuditEvent")]
  run --> state["State folder: canary manifest, watch record, since when updates wait"]
  next --> watch["The watch branch: local breaker + canary files + watch record"]
  watch --> canary{"A canary file was touched?"}
  canary -- yes --> cut["An existing action: isolate (demo ledger) + pause outbound model calls"]
  canary -- no --> breaker["The breaker's own decision, as before"]
  cut --> notice["Said at the page's next poll"]
  backup["npm run basics -- backup"] --> snap["Snapshot + sha256 manifest + restore drill"] --> ledger
```

The three paths do not depend on each other: the check is something you ask for; the watch is something the server does every minute; the backup is something you run in the terminal. All they share is the ledger and the state folder.

## 7. Models

The features added here **use no large model**. The check, the limiter, the canary files, the backup and the two telemetry rules are deterministic code and work the same offline and with no model.

Where Athena uses models has not changed. It is listed here for comparison (details in [MODEL-STACK.en.md](MODEL-STACK.en.md) and [MODELS-AND-DATA-FLOW.en.md](MODELS-AND-DATA-FLOW.en.md)):

| Use | Which model | What the model may decide |
| --- | --- | --- |
| Chat replies | The five-seat stack: Qwen3 on the local Ollama, or a hosted seat you gave a key for | Only what to say; the reply passes two checks |
| Proposing a reading for a statement no rule recognised | Local Ollama seats only | Only one of a fixed set of classes, and you must answer 「确认」 (confirm) |
| Security-audit hunting and verification | Local Ollama seats only | Only "needs validation" or "rejected" |
| Injection check | A local text classifier | Only "normal" or "injection" |
| **Basics check, limiter, canary files, backup** | **No model** | — |

This is deliberate. The OpenAI half of the article is about finding flaws with AI. The Bank of Japan half is about what has to be done before that. Athena's security audit ([SECURITY-AUDIT.en.md](SECURITY-AUDIT.en.md)) answers the first; this page answers the second.

## 8. Code

| File | Lines | What it does |
| --- | --- | --- |
| `src/lib/os/basics/index.ts` | 315 | Assembles the ten items, orders "do these first", writes the ledger, builds the reply |
| `src/lib/os/basics/exposure.ts` | 264 | Reads, classifies and ranks listening ports |
| `src/lib/os/basics/patch.ts` | 235 | Patch reading, grading, the clock for waiting updates |
| `src/lib/os/basics/backup.ts` | 336 | Snapshot, manifest, encryption, restore drill, backup posture |
| `src/lib/os/basics/canary.ts` | 182 | Planting, checking and resetting canary files; the trip decision |
| `src/lib/os/basics/credentials.ts` | 204 | Credential checks on `.env`, the build output and the source |
| `src/lib/os/basics/coverage.ts` | 112 | The hourly watch record |
| `src/lib/os/basics/retention.ts` | 80 | Retention reading and the explicit clean-up |
| `src/lib/os/basics/metrics.ts` | 73 | The three quality numbers |
| `src/lib/os/basics/remote-login.ts` | 143 | SSH and Remote Desktop settings |
| `scripts/rate-limit.cjs` | 85 | Sliding-window limiter, plain functions |
| `scripts/serve.cjs` | 154 | The front server: Host guard, limits, headless watch |
| `scripts/basics.ts` | 155 | `npm run basics` |
| `scripts/self-check-basics.ts` | 331 | Self-check for all of this, 125 assertions |
| `src/app/(console)/basics/page.tsx` | 107 | The read-only console page |
| `src/app/api/bot/route.ts` | changed | Canary files, watch record and headless notices in the watch branch; the new basics branch |
| `src/lib/os/dot-mind.ts` | changed | Recognising the `basics` intent |
| `src/lib/os/triage.ts` | changed | The rule `campaign-many-at-once`; the two ransomware-report rules made wider |
| `prisma/schema.prisma` | changed | Two new tables and one migration |

## 9. Database and ER diagram

SQLite, one file. It grew from eight tables to ten. The two new ones:

- **PostureCheck**: one row per item of a check. `runId` ties the ten rows of one check together. `detail` is JSON holding counts and names only.
- **BackupRecord**: one row per snapshot. The row stays after the backup drive is unplugged; that is how the check knows the age of the backup.

```mermaid
erDiagram
  Tenant ||--o{ ModuleState : "tenantId"
  Tenant ||--o{ SensorReading : "tenantId"
  ModuleState ||..o{ Antibody : "moduleSlug, no foreign key"
  ModuleState ||..o{ HoldoutCase : "moduleSlug, no foreign key"
  ModuleState ||..o{ AuditEvent : "moduleSlug, no foreign key"
  PostureCheck }o..|| AuditEvent : "each check writes one basics_check line, no foreign key"
  BackupRecord }o..|| SystemState : "snapshots of the same ledger file, no foreign key"

  SystemState {
    int id PK "always 1"
    boolean killSwitch
    float fitness
    int catalogSize "always 15"
  }
  Tenant {
    string id PK
    string name
    string kind
  }
  ModuleState {
    string id PK "the module's slug"
    string tenantId FK
    string status
    string gateReason
  }
  SensorReading {
    string id PK
    string tenantId FK
    string kind
    string metrics "JSON"
  }
  HoldoutCase {
    string id PK
    string moduleSlug
    boolean frozen
  }
  Antibody {
    string id PK
    string moduleSlug
    int version
    string actuator
    boolean active
  }
  AuditEvent {
    string id PK
    datetime at
    string actor
    string moduleSlug
    string action "new: basics_check, retention_prune"
    string detail
  }
  GovernanceProposal {
    string id PK
    string kind
    string title
    string status
    boolean merged
  }
  PostureCheck {
    string id PK
    datetime at
    string runId "shared by the ten rows of one check"
    string item "exposure, patch, backup and seven more"
    string status "ok, attention, action, unknown"
    int score "0, 20, 50, 90"
    string summary "one sentence for a person"
    string detail "JSON: counts and names"
  }
  BackupRecord {
    string id PK
    datetime at
    string fileName "athena-ledger-time.db or .db.enc"
    string location "the backup folder"
    string deviceId "device number of that disk at backup time"
    boolean sameDevice "same disk as the ledger or not"
    int bytes
    string sha256
    int rows "sum of table rows at backup time"
    datetime verifiedAt "nullable"
    boolean verifyOk "nullable: no drill yet"
  }
```

The full columns of the eight older tables are in [CODE-AND-DATA.en.md](CODE-AND-DATA.en.md).

Outside the ledger, the state folder (`~/.local/state/athena/` on Linux, `%LOCALAPPDATA%\athena\` on Windows) gained four things:

| File | Content |
| --- | --- |
| `canary.json` | Path, sha256 and planting time of each canary file |
| `canary/` | Athena's own pair of canary files |
| `watch-beats.json` | Number of readings in each hour of the last eight days |
| `patch-pending.json` | Since when updates have been waiting |

## 10. Directory tree

Only the parts this change touches. `+` is new, `~` is changed.

```text
Athena/
├── .env.example                      ~ five new optional settings
├── package.json                      ~ adds npm run basics
├── docs/
│   ├── AI-ERA-BASICS.{zh,en,ja}.md   + this page
│   └── GETTING-STARTED.{zh,en,ja}.md ~ adds the check, the backup and links to coding-agent deployment guides
├── prisma/
│   ├── schema.prisma                 ~ PostureCheck, BackupRecord
│   └── migrations/20261116100000_basics/migration.sql   +
├── scripts/
│   ├── serve.cjs                     ~ Host guard + request limits + headless watch
│   ├── rate-limit.cjs                + sliding-window limiter
│   ├── basics.ts                     + npm run basics
│   ├── self-check.ts                 ~ calls the file below
│   └── self-check-basics.ts          + 125 assertions
└── src/
    ├── app/
    │   ├── (console)/
    │   │   ├── layout.tsx            ~ the left column gains 「基本功体检」
    │   │   └── basics/page.tsx       + read-only page
    │   └── api/bot/route.ts          ~ watch branch, basics intent
    └── lib/os/
        ├── basics/                   + ten files, see section 8
        ├── dot-mind.ts               ~ basics intent
        ├── triage.ts                 ~ three rules
        └── local-breaker.ts          ~ exports the state folder
```

## 11. Tests

**Self-check** (`npm run check`) gained 125 assertions. They use no network and no model, and do not depend on the machine they run on: host readings are replaced by sample text, files live in a temporary folder, and the ledger is a temporary copy of the real one. They cover: parsing the port output of both systems; every line of the patch grade; key values never appearing in any reading; the limiter under a fake clock; writing a backup, failing the drill after one byte is changed, encryption and a wrong passphrase; a canary file changed, deleted, renamed, and a whole folder unplugged; retention deleting only on the explicit command; the whole ten-item check; chat intents and telemetry rules.

**Live tests** ran in an isolated scratch copy with its own ledger and state folder:

| What was tested | Result |
| --- | --- |
| Time for the check (Ubuntu under WSL) | About 2 seconds |
| A foreign Host on a development endpoint | 403, in development and in production mode |
| 125 writes sent in one burst | 120 allowed, 5 answered 429 with `Retry-After` |
| The server's own watch while writes are limited | Reads as usual; an outside request claiming the internal header still gets 429 |
| No page open, 20 seconds after the server starts | The watch record is already written |
| A canary file rewritten, no page open | Found within 22 seconds; the ledger has the breaker hit; the page's next poll gets the sentence, and the poll after that does not repeat it |
| Backup and drill | A snapshot of 147,456 bytes and 116 rows; sha256 matches, it opens, the integrity check passes, row counts match |
| Encrypted backup, no passphrase given | Says "cannot run the restore drill" and does not record a failed drill |
| The two read-only readings on a real Windows 11 machine | The port reading takes under 1 second and finds 92 sockets, merged into 75 entries; the patch reading takes 6 seconds; the Remote Desktop setting can be read |

**Held-out set**: an independent agent that could not see the matching rules wrote a set of test sentences; it was frozen and run once. The result is in the update at the end of this section.

**Independent review**: two unrelated reviewers read all the new code, one for correctness and one for safety boundaries. Their findings and what was done are in the update at the end of this section.

(These two paragraphs are filled in when the review is complete.)

## 12. Deployment guides

### 12.1 Do it yourself

The full steps for programming beginners are in [GETTING-STARTED.en.md](GETTING-STARTED.en.md): install Node.js, download, install dependencies, first-time setup, start, first conversation. Once it runs, saying 「体检」 to Athena is everything on this page.

### 12.2 Let a coding agent install it for you

If you use a coding agent, these are the three vendors' official installation guides. The official pages are authoritative; the commands below are what those pages showed on 2026-11-16.

| Agent | Official guide | Install (macOS, Linux, WSL) |
| --- | --- | --- |
| Claude Code (Anthropic) | [Quickstart](https://code.claude.com/docs/en/quickstart) · [Setup details](https://code.claude.com/docs/en/setup) | `curl -fsSL https://claude.ai/install.sh \| bash`, then run `claude` in the project folder |
| Codex (OpenAI) | [Quickstart](https://learn.chatgpt.com/docs/quickstart) · [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) · [Source repository](https://github.com/openai/codex) | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`, then run `codex` |
| Muse Code (Meta) | [Quickstart](https://dev.meta.ai/docs/quickstart) | `curl -fsSL https://dev.meta.ai/install.sh \| bash`, then run `muse` |

A few cautions:

- Codex's older addresses under `developers.openai.com/codex/...` redirect to `learn.chatgpt.com`. Both are OpenAI's own domains.
- Muse Code's official domain is `dev.meta.ai`. The site `musecodes.io`, which appears in search results, says in its footer that it is an unofficial fan site, and some tutorials print the install address with a different domain. Use `dev.meta.ai` only.
- On Windows each of the three has its own PowerShell install command; see the official page.
- Before running an install that downloads a script and executes it, check that the address is one of the official domains in the table.

With the agent installed, give it this in an empty folder:

```text
Please clone the defense-model-stack branch of https://github.com/Victory963/Athena into the current folder,
follow docs/GETTING-STARTED.en.md to install the dependencies and run npm run setup,
then run npm run check to confirm the self-check passes, and run npm run basics and read me the result.
Do not modify the code, do not commit or push, and do not write any key into a file. Ask me before anything I should decide.
```

You can see and approve every step in the agent's own interface. Do not paste an API key into the conversation; keys go into `.env` only.

### 12.3 Let a coding agent run the full security audit

Auditing Athena's own code in a sandbox with Cloudflare's security-audit-skill, and importing the result into Athena, is described in [SECURITY-AUDIT.en.md](SECURITY-AUDIT.en.md). How Claude Code loads skills is in [its skills documentation](https://code.claude.com/docs/en/skills).

## 13. Known limitations

- **Listening scope is not exposure.** "Open to all network interfaces" describes where the socket listens. Whether a firewall or router blocks it, Athena does not read. Under WSL the reading describes WSL's own network, not the Windows host's.
- **Process names are readable only for your own account.** On Linux, processes of other accounts show no name, and classification falls back to the port number.
- **The patch reading does not match vulnerability identifiers.** Athena does not know which update fixes a vulnerability that is being exploited, so it uses "how long it has waited" instead. There is no patch reading yet on Fedora, RHEL or macOS.
- **The scope of a credential cannot be seen.** What a key may do at the provider cannot be read from this machine.
- **The backup covers Athena's ledger only.** Backing up the whole computer is yours to do. "Same disk" is judged by device number; network drives and cloud-synced folders cannot be told apart.
- **Canary files are a tripwire.** See 4.4.
- **Limits are counted per source address.** Athena listens on this machine only, so every request comes from the same address and the limits are in effect global.
- **The headless watch needs the server running.** With the computer off or Athena not started there is no watch.
- **The held-out set is one set of sentences, run once.** It shows the behaviour on that set and does not generalise to every phrasing.
- **Limits of the research.** OpenAI's own pages could not be opened; the Bank of Japan's slides are not public; CISA's table of timelines is an image; the FBI's own notice could not be opened. Section 2 marks each of these.

## 14. Sources

The South Korean incidents:
[Korea Herald](https://www.koreaherald.com/article/10892290) ·
[Korea Times](https://www.koreatimes.co.kr/business/banking-finance/20261002/shinhan-kb-kookmin-data-breaches-raise-concerns-over-ai-powered-cyberattacks) ·
[syndicated Reuters copy](https://www.globalbankingandfinance.com/crowdstrike-china-based-suspect-used-ai-tools-south-korean/) ·
[CrowdStrike's report](https://www.crowdstrike.com/en-us/blog/unknown-threat-actor-uses-artex-to-target-south-korean-finance/) ·
[full repost of the Financial Services Commission's press release](https://www.ikbn.news/news/article.html?no=215573) ·
[BleepingComputer on the FBI notice](https://www.bleepingcomputer.com/news/security/fbi-warns-artex-ai-hacking-tool-is-powering-global-cyberattacks/)

The Bank of Japan and the Financial Services Agency:
[Security Days Fall 2026 Tokyo session list](https://f2ff.jp/event/secd/2026-fall/tokyo/session) ·
[the Agency's release page](https://www.fsa.go.jp/news/r7/sonota/20260522-5/20260522.html) ·
[the Agency's original PDF](https://www.fsa.go.jp/news/r7/sonota/20260522-5/01.pdf) ·
[the Bank's release page](https://www.boj.or.jp/finsys/release/frel260522a.htm) ·
[the Bank's English PDF](https://www.boj.or.jp/en/finsys/release/data/frel260615a.pdf)

The Japanese government:
[YATA-Shield main text](https://www.cyber.go.jp/pdf/press/20260518_AI_CS_Package.pdf) ·
[notice to critical-infrastructure operators](https://www.cyber.go.jp/pdf/press/20260518_AI_CS_Critical_Infrastructure.pdf) ·
[notice of 9 October](https://www.cyber.go.jp/pdf/press/taiou.pdf) ·
[notice of 5 November](https://www.cyber.go.jp/pdf/press/261105_taiou.pdf) ·
[one page for individuals](https://www.cyber.go.jp/pdf/tokusetsu/for_individuals.pdf) ·
[emergency package of 6 November](https://www.cas.go.jp/jp/seisaku/cybersecurity_kakuryokaigi/pdf/countermeasure.pdf)

Anthropic and OpenAI:
[assessment of Mythos Preview](https://www.anthropic.com/research/mythos-preview) ·
[Glasswing progress update](https://www.anthropic.com/news/glasswing-initial-update) ·
[Cyber Verification Program](https://support.claude.com/en/articles/14604842-cyber-verification-program) ·
[SecurityWeek](https://www.securityweek.com/anthropic-introduces-3-tier-cyber-verification-program-for-ai-access/) ·
[OpenAI's Sophos story](https://openai.com/index/sophos/) ·
[Help Net Security](https://www.helpnetsecurity.com/2026/09/04/openai-daybreak-frontline-defenders-access/) ·
[third-party analysis of the Defense Factory](https://kenhuangus.substack.com/p/openais-defense-factory-turns-vulnerability)

US CISA:
[BOD 26-04](https://www.cisa.gov/news-events/directives/bod-26-04-prioritizing-security-updates-based-risk) ·
[BOD 23-01](https://www.cisa.gov/news-events/directives/bod-23-01-improving-asset-visibility-and-vulnerability-detection-federal-networks) ·
[Known Exploited Vulnerabilities catalogue](https://www.cisa.gov/known-exploited-vulnerabilities-catalog)

Every source and open-source resource Athena uses is in [SOURCES.en.md](SOURCES.en.md).
