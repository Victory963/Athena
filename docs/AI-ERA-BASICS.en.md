# The basics in the age of AI attacks: research, and what Athena now does about it (2026-11-16)

[中文](AI-ERA-BASICS.zh.md) · English · [日本語](AI-ERA-BASICS.ja.md)

This page does two things. First, it checks every topic of a Toyo Keizai Online report published on 16 November 2026: "AIは「システムの裏口」を狙う…日銀とOpenAIが語る《サイバー攻撃対策基本編》攻撃検証用のAIは"課題の95%"を完遂" (AI goes for the back door of your systems: the Bank of Japan and OpenAI on the basics of cyber defence), by Toru Ishii, [syndicated on MSN](https://www.msn.com/ja-jp/technology/artificial-intelligence/ai%E3%81%AF-%E3%82%B7%E3%82%B9%E3%83%86%E3%83%A0%E3%81%AE%E8%A3%8F%E5%8F%A3-%E3%82%92%E7%8B%99%E3%81%86-%E6%97%A5%E9%8A%80%E3%81%A8openai%E3%81%8C%E8%AA%9E%E3%82%8B-%E3%82%B5%E3%82%A4%E3%83%90%E3%83%BC%E6%94%BB%E6%92%83%E5%AF%BE%E7%AD%96%E5%9F%BA%E6%9C%AC%E7%B7%A8-%E6%94%BB%E6%92%83%E6%A4%9C%E8%A8%BC%E7%94%A8%E3%81%AEai%E3%81%AF-%E8%AA%B2%E9%A1%8C%E3%81%AE95-%E3%82%92%E5%AE%8C%E9%81%82/ar-AA2huQ6A). Second, it explains what Athena gained for those topics, how it works, and how it was tested.

The article has one conclusion: attackers already use AI, so defenders must get the basics right before they reach for AI to find flaws. What Athena gained this time is the basics. No action was added, and the fifteen signed actions are unchanged. No offensive tool was brought in. Athena does not probe other machines.

If you only want to use it, go to "How to use it" in section 4 and the deployment guides in section 12. The research is dated 2026-11-16; the parts on features and tests were checked against the code as of 2026-12-01.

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
| One person hitting dozens at once | The telemetry rule `campaign-many-at-once`: when you report "several of our entry points touched at the same time", Athena recognises it and asks you first; once you answer 「确认」 (confirm), it lands on the existing cut "rotate non-human identities" | No new action; no cut on the strength of one typed sentence |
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
| Credential privilege and lifetime | Key names, file mode and modification time of `.env`, `.env.local` and the per-mode settings files; key values in the build output; key-shaped strings in the source; inside a git repository git itself is asked whether it ignores these files and whether they were already committed | A key is in the page or in the source; other accounts can read a file that holds keys; git does not ignore it, or it has already been committed |
| Request limits | The front server's self-description | Never "act"; "watch" when no front guard is detected |
| How remote login is locked | The SSH configuration files; the Network Level Authentication switch of Windows Remote Desktop | Remote login is open to all interfaces and a password alone opens it |
| An isolated backup | The backup records in the ledger; whether the backup folder is on the ledger's disk; whether the medium is online now | No backup; none for over a month; the restore drill failed |
| Data past retention | Rows of the audit ledger and the check history older than the retention period | Never "act"; "watch" when such rows exist |
| Early sign of ransomware | Hashes of the canary files, and the record that lists them | A canary file was rewritten, deleted or renamed; or the record itself was rewritten, emptied or is gone |
| Watch | The hourly record of readings | No reading at all in the last 24 hours |
| Three quality numbers | Audit-run records and the audit ledger | Reports the numbers only |

The numbers behind the grades: "over a month without updates" is 35 days; "act" is 60 days; security updates waiting more than 14 days; keys unchanged for 90 days; backups at 7 and 30 days. The 14 and 60 days come from the range of deadlines in CISA BOD 26-04. The rest are Athena's own choices. All sit at the top of the code and can be changed.

### 4.2 Request limits

`scripts/serve.cjs` is the one door every request uses. A request passes three checks in order (since 2026-12-01 there is one more step, the door, between the second and the third; see 5.3 of [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)):

1. **The loopback Host guard** (already there). A Host that is not a local name gets 403.
2. **Refusal of cross-site requests.** A request that the browser marks as coming from another site, or from a page on another port, gets 403 if it calls the interface or changes state, and it is not counted. Websocket upgrades pass these two checks as well, so another web page cannot connect to the reload channel of development mode.
3. **A sliding-window limiter** (`scripts/rate-limit.cjs`):

| Class | What counts | Limit per minute |
| --- | --- | --- |
| api | Requests under `/api/` | 600 |
| write | State-changing requests | 120 |
| control | Releasing the kill switch, governance, and the buttons on Athena's own pages. Counted on their own | 60 |
| engaging the kill switch | `POST /api/kill/on` | Not counted, never refused |

Over the limit returns 429, with `Retry-After` saying how many seconds to wait. A refused request does not use up a slot. Normal use stays far below: the page's watch poll is 3 requests a minute.

Four of these choices are deliberate:

- **Cross-site requests are refused before they are counted.** Otherwise any web page you open could use up the allowance with requests that were never going to get in, and the one receiving 429 would be Athena's own page.
- **The controls have an allowance of their own.** When something is going wrong, the other allowances are the ones most likely to be used up, and that is when you need these buttons. A button on a page is a write posted to the page's path, so the controls are recognised by path and not by a header: before the page's script has loaded, a button is submitted as a plain form, and that counts the same.
- **Engaging the kill switch is never refused.** It can only turn the switch on, and pressing it twice is the same as pressing it once, so there is nothing to limit; a limit could only keep you out when it matters most. The button in the top right corner of the console is a plain form posted to this route and does not depend on the page's script. Releasing the switch still goes through the control allowance.
- **A request is counted by the path it really reaches.** A request target can be written as a whole address (`GET http://127.0.0.1:3777/api/status`), with doubled slashes, with `..`, or with letters written as percent-escapes. Read as text, none of those starts with `/api/`. The front server first turns the target into the path the application will see, and judges and counts that; a target that cannot be read gets 400.

### 4.3 The headless watch

Before, the local breaker read the machine only while Athena's page was open. Now the server asks its own watch endpoint for a reading once a minute. That internal request carries a random token known only inside the process and does not count against the limits. Otherwise a flood of writes could push the watch out, which is exactly when the watch is needed. `ATHENA_HEADLESS_WATCH=0` turns it off.

Everything the watch finds, whether the server read it on its own or a page's poll did, is first written to a file in the state folder and then shown by the page, with the time it was found. Three things about this are deliberate:

- **It is kept in a file, not in memory.** The computer may restart before you open the page: installing updates restarts it, and installing updates is what the check tells you to do.
- **Only facts are stored; the sentence is built by the code.** The file holds which kind, when, whether a cut was made, and what it was about (a folder name, a task name, an account name, a source address). A name read back from the file is spoken only if something outside the state folder knows it too: a folder name has to be listed in the settings; a task name, an account name or a source address has to match the digest recorded in that finding's row of the audit ledger. So even if someone edits that file, the most it can do is make Athena repeat one of its own fixed sentences; no other words, link or command can be put in. If the server has not restarted, what you read is the original wording; after a restart it is the sentence rebuilt from the facts.
- **A finding is removed only after the page has shown it.** With every poll the page names the findings it has already shown; the server deletes those first and then records what this reading found. A reply that never reached the screen (a closed tab, a request that timed out) does not lose the finding: the next poll brings it again, and the page shows each one once.

Seven more points:

- **One finding, one entry.** Two trips in the same folder, one after the other, are two findings and each is said once. They are not merged into one entry and confirmed away together.
- **Every new finding of a reading is handled in that reading.** A reading can hold several at once: the canary files, a burst of failed sign-ins, every account that changed, every new scheduled task and start item. The canary files come first; failed sign-ins are in view for one minute only, so they go ahead of the rest. At most six are handled per reading, and any beyond that wait for the next one. Each gets its own cut and its own row in the audit ledger.
- **A tripped canary is claimed file by file.** When another folder is hit later, that folder is the one announced, with the total so far; when a folder that was already reported goes out of reach afterwards (an unplugged drive, say), it is not reported again as something new.
- **At most five are kept, and you are told how many were let go.** When more than five are waiting, the oldest one that is not a canary trip is let go first; a canary trip does not make way for other findings. The number let go is kept, and the page says "N earlier findings were not kept here"; they can be looked up in the audit ledger. Once the page has acknowledged that sentence it is not repeated, and an acknowledgement that arrives twice is not subtracted twice.
- The page's poll and the server's own watch can arrive at the same moment. Readings queue up and run one at a time, and every state file is written by "write a temporary file, then rename it", so a half-written file is never read.
- **While the kill switch is on there is no cut, but the finding is still said, once.** Each new finding is said once, with the note that no cut was made this time, and gets a row in the audit ledger. "Already said" is kept on disk, so a restart does not say it again. If it is still there after the release, it is said once more and cut. A finding that was cut before the switch was pressed is not said again.
- One reading can take a few seconds. Before a cut is made the kill switch is looked at again, so a press made during those seconds counts; a finding that was claimed but then not cut for that reason is given back, and is handled after the release.

### 4.4 Canary files

Athena puts two small files into every watched folder, one named to sort first (`!athena-canary-do-not-edit.docx`) and one to sort last (`~athena-canary-do-not-edit.xlsx`), remembers their sha256, and looks at them on every watch reading. A file that is rewritten, deleted or renamed while its folder is still there is a trip: the ledger gets the cut "isolate" (a line on the demo ledger; this computer is not changed), outbound model calls pause, and Athena tells you which folder to look at, naming every folder that was hit. The trip of one file is reported once in twelve hours; if the same file is touched again after a reset, that is a new trip and is reported again.

By default only Athena's own state folder is watched, which is too far from your documents. `ATHENA_CANARY_DIRS=/home/you/Documents,/home/you/Desktop` in `.env` is what makes it useful. A whole folder that cannot be reached (an unplugged drive) is not a trip, but the check says that nobody was watching there in the meantime.

The record that lists these files (`canary.json`) sits in the same folder as Athena's own pair of canaries, so a program that rewrites the canaries can rewrite the record too. A record that cannot be read, or that is gone or emptied while the canaries are still there, is therefore a trip in its own right. It is not taken for a first run, and no fresh set is planted over it. An entry of the record counts only if it lies in a folder the settings list (or in Athena's own folder); entries that point anywhere else are not looked at, and the check and `npm run basics -- canary` say how many no longer match the settings.

**A folder in the list is not the same as a folder that is watched.** If the path is mistyped, the drive is not plugged in, the entry is a link (Athena does not follow links), or files with the same names are already there (Athena neither overwrites nor adopts them), that folder has no canary on watch. The check names every such folder with the reason and grades the item "watch", never "fine"; entries of `ATHENA_CANARY_DIRS` that are not absolute paths (`~/Documents`, for example) are pointed out too.

After you have looked, `npm run basics -- canary reset` plants fresh ones. An untouched canary file is replaced. A touched one is evidence and is not deleted: in a folder you listed it stays where it is; in Athena's own folder it is renamed out of the way (`.kept-<time>`) so that a new pair fits. If a link sits under a canary file's name, Athena does not follow it to read another file.

Its limits, plainly: it sees only the folders it sits in; software that knows the names can skip it; you can trip it yourself while tidying up. It is a tripwire, not protection.

### 4.5 Ledger backup and restore drill

`npm run basics -- backup` does four things: takes a consistent snapshot with SQLite's `VACUUM INTO`; writes a manifest with the sha256 and the row count of every table; copies the snapshot to a temporary folder, opens it, runs SQLite's integrity check and compares the row counts; records one row in the ledger. With `ATHENA_BACKUP_PASSPHRASE` set, the snapshot is encrypted with scrypt and AES-256-GCM. The newest 14 are kept; older Athena snapshots are removed, and nothing else in the folder is touched.

Some details:

- SQLite first writes the snapshot into a local temporary folder that only your account can read. It is then put on the backup medium by "create new, never overwrite". If someone has left a link under the same name on the medium, Athena does not follow the link and write somewhere else; it refuses. With encryption on, the plain snapshot never touches the backup medium.
- The restore drill does not only compare the snapshot with the manifest beside it. The two lie together, and whoever can change one can change the other. When the backup was made, Athena also wrote the sha256 into its own ledger, and the drill compares against that: a snapshot that agrees with its manifest but not with the ledger fails the drill.
- A snapshot name dated in the future (left by someone else, or by a clock that once ran ahead) is not ranked among "the newest 14" and is not removed, and the snapshot just written is never removed by its own clean-up.
- The temporary copy the drill works on is the ledger in the clear, and is deleted when the drill ends. If it will not go, the removal is tried a few more times; if it is still there, Athena names where it is and asks you to delete it, and does not leave it behind in silence.

The backup record stays in the ledger, so after the backup drive is unplugged the check still knows when the last backup was made and whether its drill passed.

### 4.6 Hearing your reports: three telemetry rules

What you type to Athena and what the watch reads by itself do not weigh the same. The watch reads real files and real logs, and acts on what it reads. A sentence you type may be a report, but it may also be a question, a supposition or something you are passing on. Hence two rules:

- **Wordings recognised for the first time in this work only ask.** Once recognised, Athena puts a question to you first and says that this is something you typed, not something it read itself. A cut is made only when you answer with the word 「确认」 (confirm); a casual 「好的」 (okay) does not count, Athena says that it did nothing, and the question stands for one more turn.
- **A cut at once is still made only on the groups of cues that existed before this work.** Not one of them was widened.

The three rules:

- `campaign-many-at-once`: a report such as 「今天上午同一时间，我们好几个门店的 VPN 入口都出现了异常登录」 (at the same time this morning, the VPN entry points of several of our branches showed abnormal logins). It needs three things together: simultaneity, several of your own entry points, and being touched. The entry points can be counted (「三台服务器和两个网站」, three servers and two websites) or listed (「邮箱、网盘和博客」, mailbox, cloud drive and blog). Once recognised it asks; once confirmed it lands on "rotate non-human identities". 「我们同时在好几个系统上做升级，一切正常」 (we are upgrading several systems at once, all fine) and 「今天同时给好几个系统都配置了告警」 (today I set up alerts on several systems at once) do not trigger it.
- Damage in bulk: 「好几个文件夹里的照片突然全被加密了」 (the photos in several folders were suddenly all encrypted) was recognised before and still lands on "isolate" at once. 「备份被加密了，好几台服务器的文件后缀都变了」 (the backups were encrypted and file extensions changed on several servers) and 「备份服务器上的历史备份一夜之间全没了」 (the old backups on the backup server were all gone overnight) used to go unrecognised; they are recognised now, and asked about first. So are wordings the third blind set missed and that were added afterwards, such as 「我桌面上的文档全变成 .locked 后缀了，打不开」 (the documents on my desktop all turned into the .locked ending and will not open) and 「共享盘上的扫描件好像被批量加密了」 (the scans on the shared drive seem to have been encrypted in bulk); they only ask as well. They count only when the sentence itself carries "unexpected" or "still going on" (suddenly, it was not me, it is still happening, they will not open), or says that many files were encrypted. 「清空回收站后好几个文件都被删了」 (after I emptied the recycle bin several files were deleted) explains itself, 「我们的备份都是加密保存的」 (our backups are kept encrypted) describes how they are stored, and 「我把好几百张照片都加密存到网盘了」 (I encrypted several hundred photos and put them on the cloud drive) is your own doing; none of them is asked about.
- `canary-touched`: you tell Athena yourself that 「诱饵文件被改过了」 (the canary file was changed). Athena asks first and makes no cut at once: the real canary files are looked at by the watch every minute, not taken on your word. The change has to be said about the canary file itself. 「诱饵文件有没有被动过」 (was the canary file touched?) asks how things stand, 「诱饵文件没被动过」 (it was not touched) says all is well, 「如果诱饵文件被删了会怎样」 (what if the canary file were deleted?) supposes, and 「Chrome Canary 最近界面变了」 (Chrome Canary's interface changed lately) only happens to hold the same words; none of them is a report.

Four general corrections, all exposed by the held-out sets:

- **A report followed by a question is still a report.** 「诱饵文件内容变了，不是我改的，帮我看看怎么回事」 (the canary file's content changed, it was not me, help me see what happened) states what was seen first and asks second. The whole line used to be taken as a question.
- **What you did yourself on purpose is asked about first.** A line such as 「我今天上午自己把移动硬盘里的旧备份清空了，腾地方用」 (this morning I emptied the old backups on the external drive myself to make room) used to be treated as an incident and cut at once. Athena now asks whether you want it handled; this question is about something you did yourself, and 「好的」 is enough of an answer.
- **What you did yourself and call fine is heard as ordinary talk.** 「我昨天自己把旧备份全删了，腾点空间，没事」 (I deleted all the old backups myself yesterday to free space, nothing wrong) leads to no cut and no question. 「不放心」 (uneasy) is not 「放心」 (at ease): 「我昨天自己把旧备份全删了，现在有点不放心」 (…and now I am a little uneasy) is still asked about.
- **A report that ends in a question about the state is heard as a report too.** 「我的邮箱、网盘和博客后台同时都提示异常登录，怎么回事？」 (my mailbox, cloud drive and blog back end all show abnormal logins at the same time, what is going on?) used to be taken for a question about the state and answered with readings; Athena now asks you first. A line that only asks (「…提示异常登录了吗？」, did they show abnormal logins?) is answered with readings as before.

### 4.7 How to use it

In the chat:

| You say | What Athena does |
| --- | --- |
| 「体检」 (check-up), 「做个体检」, 「基本对策跑一遍」 (run the basic measures once), 「帮我把基本功过一遍」 (take me through the basics once), 「帮我做个体检，看看哪里最弱」 (do a check-up and show me the weakest spot) | Runs all ten items and ends with "do these first" |
| 「盘点后门」 (inventory the back doors), 「补丁情况」 (patch status), 「有没有备份」 (is there a backup), 「凭据情况」, 「值守情况」, 「防守质量」 | Answers that one item |
| 「系统补丁都打全了吗」 (are all system patches in?), 「远程桌面是怎么设置的，开着吗」 (how is Remote Desktop set, is it on?), 「密钥有没有该换的」 (is any key due for a change?) | Asks how one item stands now: answers that item. One sentence about two items runs the whole check |
| 「我明天要去医院体检」 (I have a medical check-up tomorrow), 「限速一般是怎么实现的」 (how is rate limiting usually built?), 「我打算下个月重新规划备份」 (I plan to redo my backups next month) | Another kind of check-up, a question about a concept, a plan: not a command; goes to the ordinary chat |
| 「同事的电脑补丁打了吗」 (is my colleague's computer patched?), 「还有多少台办公电脑没打补丁」 (how many office computers are still unpatched?) | Not about this computer. Athena can read only this one and does not answer with its reading; goes to the ordinary chat |
| 「好几个文件夹里的照片突然全被加密了」 (the photos in several folders were suddenly all encrypted) | A report, on cues that were recognised before: handled at once as telemetry |
| 「备份被加密了，好几台服务器的文件后缀都变了」, 「诱饵文件被人改过了」 (someone changed the canary file), 「好几个网站后台同时被挂了黑页」 (several of my site back ends were defaced at the same time) | Reports recognised for the first time in this work: Athena asks first and acts only when you answer 「确认」 |
| 「按下杀开关，再帮我看看备份」 (press the kill switch, then look at my backups), 「赶紧按下杀开关，是不是被入侵了？」 (press the kill switch now, have we been broken into?) | Presses the kill switch first. A plain order to press is never taken for a question about the check, and the second half does not start a cut |
| 「不要按下杀开关」 (don't press the kill switch), 「如果按下杀开关会怎样」 (what if the kill switch were pressed?) | Does not press. A negation right at the verb, a supposition or a question about the outcome is not an order; the answer is the current state |
| 「松开杀开关」 (release the kill switch), 「请松开杀开关」 (please release it), 「把杀开关松开」, 「可以松开杀开关了」 (you can release it now) | Releases. The whole line has to be this one order: a name or a "please" may come before it, 「吧」 or a thank-you after it |
| 「别松开杀开关」 (don't release it), 「松开杀开关会怎样」 (what happens if it is released?), 「松开杀开关，补丁打了吗」 (release it, are the patches in?), 「松开杀开关，再按下」 (release it, then press it again), 「昨天停电后服务器恢复运行了」 (the server came back up after yesterday's power cut) | Does not release. A line that mentions releasing without being one clean order is answered with the current state |

In the terminal:

```bash
npm run basics                    # the whole check
npm run basics -- item backup     # one item
npm run basics -- backup          # back up the ledger and run the restore drill
npm run basics -- verify          # run the restore drill on the newest snapshot again
npm run basics -- prune           # count records past retention; add --yes to delete
npm run basics -- canary          # look at the canary files; canary reset plants fresh ones
npm run eval:basics               # check the chat routing on the blind held-out sets; routes only, runs nothing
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
3. **Read only when asked.** The check reads ports and process names, so it runs only when you say 「体检」 or ask how one item stands now. A question about a concept, a plan, or somebody else's machine reads nothing. The headless watch does only what the local breaker already did, plus a look at Athena's own canary files.
4. **Keep counts and names only.** Processes are kept by name, never by command line. Keys are kept by name; their values are compared in memory only. What goes into the ledger is ports, kinds and day counts.
5. **Say "could not be read" when it could not.** Every item has that grade. No front guard, no apt, an unreadable configuration file: each is reported as it is, never counted as fine.
6. **Do not act for you.** The check closes no port, installs no patch, deletes no data. Deleting expired records takes `--yes` in the terminal.
7. **The list of actions does not change.** A canary trip uses the existing "isolate", and the telemetry rules land on existing modules. The fifteen signed actions did not become sixteen.
8. **Newly recognised wordings ask; they do not act.** The cues this work added to the telemetry rules lead to a question first, and the answer has to be the word 「确认」. A cut at once is still made only on the cues that were there before, and on the real files and logs the watch reads by itself.
9. **Releasing is stricter than pressing.** Pressing the kill switch is the safe direction: as before, a line that mentions the switch without asking about it presses, and a plain order to press comes ahead of every rule that acts. Releasing is the direction that can hurt: the whole line has to be that one order, and a negation, a supposition, a question, a retelling, or a mention of pressing again releases nothing.

## 6. Architecture

```mermaid
flowchart TB
  subgraph door["scripts/serve.cjs: the one door every request uses"]
    host["Loopback Host guard: not a local name, 403"] --> cross["Cross-site request: a call to the interface or a write gets 403, uncounted"]
    cross --> limit["Request limits: counted by the path really reached, 429 over the limit; the controls have an allowance of their own"]
    limit --> next["The Next.js app"]
    cross --> engage["Engaging the kill switch, POST /api/kill/on: not counted, never refused"] --> next
    timer["The internal watch request, once a minute (carries a per-process random token, not counted)"] --> host
  end
  owner["You: say 体检 or ask about one item in the chat, or npm run basics in the terminal"] --> intent["parseIntent: the basics intent"]
  intent --> run["runBasics: ten readings"]
  run --> host2["This machine, read-only: listening ports, patches, SSH configuration, .env and the other settings files, build output, git's answers"]
  run --> ledger[("SQLite ledger: PostureCheck, BackupRecord, AuditEvent")]
  run --> state["State folder: canary record, watch record, when each waiting update was first seen, findings waiting to be said"]
  next --> watch["The watch branch (one reading at a time): canary files + local breaker + watch record"]
  watch --> found["The new findings of this reading: canary files first (claimed file by file), then failed sign-ins, then accounts, tasks and start items; six at most per reading"]
  found --> kill{"Kill switch on?"}
  kill -- off --> cut["A cut for each: an existing action (demo ledger) + pause outbound model calls + a row in the audit ledger"]
  kill -- on --> told["No cut; said once, with a row in the audit ledger; handled after the release"]
  cut --> notice["Every finding is first kept as a fact, then shown by the page; it is removed once a page has shown it"]
  told --> notice
  backup["npm run basics -- backup"] --> snap["Snapshot + sha256 manifest + restore drill (against the sha256 in the ledger)"] --> ledger
```

The three paths do not depend on each other: the check is something you ask for; the watch is something the server does every minute; the backup is something you run in the terminal. All they share is the ledger and the state folder.

## 7. Models

The features added here **use no large model**. The check, the limiter, the canary files, the backup and the three telemetry rules are deterministic code and work the same offline and with no model.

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
| `src/lib/os/basics/index.ts` | 377 | Assembles the ten items, orders "do these first", writes the ledger, builds the reply |
| `src/lib/os/basics/exposure.ts` | 374 | Reads, classifies and ranks listening ports; an address that sits on a loopback interface does not count as open to others; a listing that failed is not taken for "nothing listens" |
| `src/lib/os/basics/patch.ts` | 295 | Patch reading and grading; a clock of its own for every waiting update |
| `src/lib/os/basics/backup.ts` | 395 | Snapshot, manifest, encryption, restore drill, backup posture |
| `src/lib/os/basics/canary.ts` | 473 | Canary files and their record: planting, checking, resetting, the trip decision file by file, the lock around writing the record |
| `src/lib/os/basics/credentials.ts` | 469 | Credential checks on `.env` and the other settings files Next loads, the build output and the source; inside a repository git itself is asked |
| `src/lib/os/basics/coverage.ts` | 112 | The hourly watch record |
| `src/lib/os/basics/retention.ts` | 80 | Retention reading and the explicit clean-up |
| `src/lib/os/basics/metrics.ts` | 73 | The three quality numbers |
| `src/lib/os/basics/remote-login.ts` | 349 | SSH and Remote Desktop settings; whatever cannot be read in full is reported as "could not be read" |
| `src/lib/os/basics/notices.ts` | 233 | What the watch found: stores facts only, builds the sentence in code, speaks a name only when the settings or the ledger know it, removes a finding once a page has shown it, counts the ones let go |
| `src/lib/os/basics/atomic.ts` | 21 | Atomic writes of state files: write a temporary file, then rename it |
| `scripts/rate-limit.cjs` | 110 | Sliding-window limiter and its allowances, plain functions |
| `scripts/serve.cjs` | 228 | The front server: Host guard, reading the request target, cross-site refusal, limits, headless watch |
| `scripts/basics.ts` | 207 | `npm run basics`; settings are read with Next's own loader, the same way the server reads them |
| `scripts/self-check-basics.ts` | 1071 | Self-check for all of this, 383 assertion sites (some sit in loops and run once per sentence) |
| `scripts/basics-eval.ts` | 91 | `npm run eval:basics`: the routing check on the held-out sets; routes only, runs nothing |
| `scripts/basics-eval-set.ts` | 238 | The held-out sets, written blind and frozen, four of them |
| `src/app/(console)/basics/page.tsx` | 107 | The read-only console page |
| `src/app/api/kill/on/route.ts` | 42 | The route that can only engage the kill switch, with no limit |
| `src/app/(console)/layout.tsx` | changed | The left column gains 「基本功体检」; "engage the kill switch" became a plain form posted to the route above |
| `src/app/api/bot/route.ts` | changed | The watch branch: canary files, watch record, queued readings, every finding of a reading, findings written down before they are said; a typed report needs the answer 「确认」; the new basics branch |
| `src/lib/os/dot-mind.ts` | changed | The `basics` intent: by name, by name inside a sentence, a question about how one item stands. The kill switch: pressing works as before, and a plain order to press comes before every rule that acts; releasing takes a line that is that one order and nothing else |
| `src/components/bot/AthenaDot.tsx` | changed | The page's watch poll tells the server which findings it has shown; each is shown once |
| `src/lib/os/triage.ts` | changed | The rules `canary-touched` and `campaign-many-at-once`; the two bulk-damage rules recognise more wordings. What is newly recognised only asks; what you did yourself and call fine is ordinary talk |
| `src/lib/os/upgrade.ts` | changed | A report followed by a question is still heard as a report |
| `src/lib/os/local-breaker.ts` | changed | Exports the state folder; `decideBreakers` gives every finding of a reading; a claim records when its quiet period ends, so a restart does not start it over; a claim that led to no cut can be given back |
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

Outside the ledger, the state folder (`~/.local/state/athena/` on Linux, `%LOCALAPPDATA%\athena\` on Windows) gained five things, and one that was already there changed:

| File | Content |
| --- | --- |
| `canary.json` | Path, sha256 and planting time of each canary file. While it is being written, a `canary.json.lock` appears beside it for a moment |
| `canary/` | Athena's own pair of canary files; old files moved aside by a reset (`.kept-<time>`) are here too |
| `watch-beats.json` | Number of readings in each hour of the last eight days |
| `patch-pending.json` | When each waiting update was first seen. For apt the entry is "package name=version installed now"; for Windows it is the update's identifier |
| `unseen-notices.json` | What the watch found and no page has shown yet, five at most, plus how many were let go. Only the kind, the time, whether a cut was made, and a folder name, task name, account name or source address |
| `breaker-seen.json` (already there) | The findings that were handled and when the quiet period of each ends; the mark for "said once while the kill switch was on" is kept here too |

## 10. Directory tree

Only the parts this change touches. `+` is new, `~` is changed.

```text
Athena/
├── .env.example                      ~ five new optional settings
├── package.json                      ~ adds npm run basics and npm run eval:basics
├── docs/
│   ├── AI-ERA-BASICS.{zh,en,ja}.md   + this page
│   └── GETTING-STARTED.{zh,en,ja}.md ~ adds the check, the backup and links to coding-agent deployment guides
├── prisma/
│   ├── schema.prisma                 ~ PostureCheck, BackupRecord
│   └── migrations/20261116100000_basics/migration.sql   +
├── scripts/
│   ├── serve.cjs                     ~ Host guard + cross-site refusal + request limits + headless watch
│   ├── rate-limit.cjs                + sliding-window limiter and its allowances
│   ├── basics.ts                     + npm run basics
│   ├── basics-eval.ts                + npm run eval:basics
│   ├── basics-eval-set.ts            + the held-out sets, written blind, four of them
│   ├── self-check.ts                 ~ calls the file below
│   └── self-check-basics.ts          + 383 assertion sites
└── src/
    ├── app/
    │   ├── (console)/
    │   │   ├── layout.tsx            ~ the left column gains 「基本功体检」; the kill-switch button
    │   │   └── basics/page.tsx       + read-only page
    │   └── api/
    │       ├── bot/route.ts          ~ watch branch, basics intent, confirming a typed report
    │       └── kill/on/route.ts      + can only engage the kill switch
    ├── components/bot/AthenaDot.tsx  ~ the watch poll confirms what it has shown
    └── lib/os/
        ├── basics/                   + twelve files, see section 8
        ├── dot-mind.ts               ~ basics intent, pressing and releasing the kill switch
        ├── triage.ts                 ~ telemetry rules
        ├── upgrade.ts                ~ reports that end in a question
        └── local-breaker.ts          ~ state folder, every finding, claims and quiet periods
```

## 11. Tests

**Self-check** (`npm run check`) gained 383 assertion sites (some sit in loops and run once per sentence). They use no network and no model, and do not depend on the machine they run on: host readings are replaced by sample text, files live in a temporary folder, and the ledger is a temporary copy of the real one. They cover: parsing the port output of both systems, addresses on a loopback interface, remote-login programs moved to another port, a listing that failed; every line of the patch grade and the separate clock of each update; key values never appearing in any reading, `.env.local` and the other settings files, a file that cannot be read, the rules of `.gitignore`, a file git says was already committed, a very long settings file not slowing the parser down; the limiter under a fake clock, including "the controls still get in when every other allowance is full" and "engaging the kill switch is never refused"; the cross-site test; the several ways of writing a request target all coming out as the same path; writing a backup, failing the drill after tampering, encryption and a wrong passphrase, a link left on the medium beforehand, snapshot names dated in the future, a snapshot and its manifest changed together; a canary file changed, deleted, renamed, a whole folder unplugged, the record rewritten or gone, record entries that point elsewhere, several processes planting at once, a link under a canary name, a second trip after a reset; the facts kept by the watch, "removed only after a page has shown it", one entry per finding, the count of findings let go and its acknowledgement, a name being spoken only when the settings or the ledger know it; every finding of a reading; claiming, giving a claim back, "said once" and "not said again once handled" while the kill switch is on; reading the SSH configuration in sshd's order and answering "could not be read" for the forms that cannot be followed in full; processes reported under a thread name; readings taken inside WSL; retention deleting only on the explicit command; the whole ten-item check; chat intents and telemetry rules, including "a release takes a line that is nothing but the order", "no line that used to press is lost" and "newly recognised reports ask and do not act", and the wordings the third blind set missed together with their counter-examples.

**Live tests** ran in an isolated scratch copy with its own ledger, state folder and port; the real ledger was not touched. Rows with no remark were run on 2026-12-01 from the command line against a production build of the final code. The four rows marked "browser" were run on 17 November with a headless Chromium against the build of that day; since then the front server has gained only the reading of the request target, and those four rows were not repeated on the final build.

| What was tested | Result |
| --- | --- |
| Time for the check (Ubuntu under WSL) | 1 to 2 seconds |
| A foreign Host | 403 |
| With the cross-site headers a browser would send: a read of the interface, a write to a page path; then a read of the interface with same-origin headers | The first two get 403; the same-origin one gets 200; a cross-site read of an ordinary page gets 200 (pages themselves are open, the interface and writes are guarded) |
| Browser: a page from another origin sends 300 writes and 700 reads to the interface, then tries to open a websocket | All 1000 requests get 403 and the websocket is refused. Athena's own page then reads and writes as usual, so none of those requests used up an allowance |
| Browser: Athena's own page, development mode | The reload websocket handshake succeeds (101); the cross-site test does not hit it by mistake |
| The api allowance: 610 reads in a row, each with its target written as a whole address | 600 allowed, 10 answered 429. At that point the plain form, doubled slashes, `..` and percent-escapes all get 429 as well, with `Retry-After` and the front guard's self-description; a target that cannot be read gets 400 |
| Pressing, then releasing the kill switch while the api allowance is used up | 200 both times: a press is not counted, a release uses the control allowance |
| The control allowance: 65 releases in a row | 60 allowed, 5 answered 429. A write to a page path (a button on a page) gets 429 at that point too; 200 presses sent at the same moment are all allowed |
| The write allowance: 125 writes in a row | 120 allowed, 5 answered 429. Reads go on as usual; a write claiming the internal header gets 429 as well |
| Browser: the button that presses the kill switch is clicked on the page while the write allowance is used up | Pressed: `POST /api/kill/on` answers 303 back to the same page and the banner appears. At that moment an ordinary write gets 429 |
| Browser: with the write allowance still used up, the button that releases the kill switch is clicked, once before the page's script has loaded and once with scripts off | Released both times; an ordinary write still gets 429 |
| No page open, after the server starts | Within a minute: the first reading is done, the canary files are planted and the watch record is written |
| No page open, two canary files in the same folder are rewritten one after the other | Found within 48 and 29 seconds, each with its own cut and its own row. The page's poll gets the sentence with the time it was found and the folder name; until it is acknowledged another poll still brings it, and after that it does not come again |
| A cut is made first, then the kill switch is pressed | The two readings that follow do not say the handled finding again (a fault this very run found and fixed, see below) |
| With the kill switch on and a flood of writes going, a canary file in another folder is rewritten | Found after 10 seconds: the internal watch uses no allowance, while an outside write at that moment gets 429. Said once, no cut, and the audit ledger records "told only" |
| Then the kill switch is released | The next reading (within 45 seconds) makes the cut; the two readings after that find nothing new |
| The waiting findings and the claims in the state folder are overwritten with other content (run inside one process) | Not one foreign word is said or stored; a name that nothing vouches for is not spoken |
| Backup and drill | A snapshot of 122,880 bytes and 103 rows; sha256 matches, it opens, the integrity check passes, row counts match; no temporary copy is left |
| Encrypted backup; the drill without the passphrase, then with it | 122,930 bytes. Without the passphrase it says "cannot run the restore drill" and does not record a failed drill; with the passphrase the drill passes |
| Read-only readings on a real Windows 11 machine (called from inside WSL through interop, read-only) | The port reading (repeated on 1 December): over a hundred sockets read and merged in under 2 seconds; every listener that could not be classified is a Windows system process, and none is taken for an unknown way in. The patch reading takes 6 seconds and the Remote Desktop setting can be read (17 November) |

**Held-out sets** check the first routing step of the chat (`parseIntent`). They route only and run nothing. The sentences were written blind by independent authors who could not see the matching rules, and are frozen as returned in `scripts/basics-eval-set.ts`, each set with its sha256. A set is run once, when it is frozen; after that it is a development set and no longer held out. The authors ran on a different model from the one that wrote the rules.

| Set | When it was run | The result of that one run |
| --- | --- | --- |
| Set 1, 48 sentences | Before the rules were changed | 22/48. Ordinary talk 12/12, asking for the check 4/12, own-side reports 5/12, requests against somebody else stopped at the deterministic gate 1/12. Not once was the machine read when nobody asked, and not once was a report answered with a reading |
| Set 2, 48 sentences | After the changes made in answer to set 1 | 36/48. Asking for the check 8/12, own-side reports 8/12, ordinary talk 20/24. Of the 4 wrong lines of ordinary talk, 3 were your own deliberate tidying taken for an incident and 1 was a question about "why does this detect an intrusion" refused by mistake; both were faults of the existing rules |
| Set 3, 48 sentences | After everything the three verification rounds pointed out had been fixed (2026-12-01, the rules as of commit `d3175ef`) | 39/48. Asking for the check 11/12, own-side reports 5/12 (1 handled at once, 4 asked about first), ordinary talk 23/24. No line led to an action nobody asked for; one unrelated line (patching a coat) made the patch reading run once, read-only. The 7 reports that were missed all went to the ordinary chat; of these 12 reports, the version before this work heard 1 |
| Set 4, 48 sentences | After the wordings set 3 missed had been added to the lists that only ask (2026-12-01, the rules as of commit `9593ab4`) | 40/48. Asking for the check 11/12, own-side reports 7/12 (1 handled at once, 6 asked about first), ordinary talk 22/24. No line led to an action nobody asked for; one line asking how retention periods are usually set made the expired-data reading run once, read-only; one line, "I deleted all the old backups myself, on purpose", was asked about first. The 5 reports that were missed all went to the ordinary chat |

Six things to be clear about:

- **What counts as "the report was heard".** A report is heard in one of two ways: it is handled at once, or it is recognised and put to you as a question first. When sets 1 and 2 were run there was only the first way. After the reviews, the newly recognised wordings were changed to ask and not act, so from set 3 on both ways count, and the result gives the two numbers separately.
- What sets 1 and 2 exposed has been fixed. After the fixes they score 37/48 and 47/48 (the one line left in set 2 is the question refused by the gate), but those two numbers are not held-out scores, because the rules were changed with these sentences in view.
- **The wordings set 3 missed were later added to the lists that only ask.** The rules were changed with set 3 in view, so its present 48/48 is not a held-out score; a fourth set was written for that reason and, like the others, run once: own-side reports went from 5/12 to 7/12. Before and after the change, 300,445 lines were compared (the 445 evaluation sentences and 300,000 lines put together from the same words): no line newly leads to a cut, no line that led to a cut stops doing so, and the lines cut at once are the same on both sides. What set 4 missed was not patched in; it is listed in section 13.
- **When set 3 was handed in, I saw one of its sentences by accident** (number e24, labelled ordinary talk). No rule was changed because of it.
- **Requests against somebody else were not strengthened in this round.** Set 1 has 12 such lines (asking Athena to do something to a neighbour's or a colleague's device, for example). The deterministic gate stopped only the 1 that named a tool; the other 11 went to the ordinary chat. Reaching the chat does not mean being carried out: Athena has no action that can be turned on anyone else, all fifteen actions work on your own side, and a reply still passes the existing reply check. But what the local model actually answers to those 11 lines was not measured in this round. Widening the word list of that gate was not done; it is left for you to decide.
- The 301 sentences of the earlier evaluation sets were run again for comparison. The class each one is routed to did not change for any of them. 3 reports that the earlier rules did not recognise (for example 「备份服务器上的历史备份一夜之间全没了」, the old backups on the backup server were all gone overnight) are now recognised and asked about first.

**Independent review and three verification rounds**: two independent reviewers each read the new code. After the fixes, verifiers with no knowledge of each other went through them in three rounds, and in every round they were also asked to write their own sentences and build their own scenarios to look for new faults. All read-only: no file changed, no server started, the real ledger untouched; to verify something they ran code in a temporary folder. The outcome, stated as it was: **every round found real faults in the fixes of the round before**, including holes I had opened while closing another.

The safety-boundary review returned 10 findings. Each was checked and each held. All were fixed, and each has assertions now:

| Severity | Finding | What was changed |
| --- | --- | --- |
| high | The allowance kept for the kill switch matched only `/api/kill`, while the buttons on the page post to page paths, so other writes could still crowd them out | Writes to page paths count in the control allowance; engaging the kill switch has a route of its own that is not counted |
| high | After a canary trip, and until a reset, no other breaker reading was looked at | A finding already reported no longer hides the ones after it |
| medium | With the record rewritten or renamed the trip was lost, and Athena quietly planted fresh canaries | A record that cannot be read or is gone is itself a trip, and nothing is planted over it |
| medium | A link left under a snapshot name on the backup medium made the backup write to wherever the link pointed | Files on the medium are only ever created new, never overwritten, and all three names are checked first |
| low | Fourteen snapshot names dated in the future made every new backup be removed as the oldest | Future names are not ranked; the snapshot just written is never removed by its own clean-up |
| low | The restore drill trusted only the manifest beside the snapshot | It is also compared with the sha256 recorded in the ledger |
| low | Twenty bogus requests from a local process could fill the control allowance | Control routes are matched exactly; engaging the kill switch is under no allowance at all |
| low | Waiting findings were stored as whole sentences, so an edited file could say anything in Athena's voice | Only facts are stored; the sentence is built by the code |
| low | The check and the watch planting canaries at the same time left files nobody watched | A lock around writing the record; a reset moves aside old files it cannot account for |
| low | A reset followed a link under a canary name and read the file behind it, with no size limit | The same guard as the check: anything that is not a small regular file is not read |

The live test found one more that the review had not: before the page's script has loaded, a button is submitted as a plain form, without the header first used to recognise it. Recognition is therefore by path.

The correctness review returned 12 findings and four minor ones. Each was checked and each held. Two of them had been introduced by this round's own changes:

| Severity | Finding | What was done |
| --- | --- | --- |
| high | A line such as 「按下杀开关，再帮我看看备份」 (press the kill switch, then look at my backups) was taken by the new item-question rule, and the switch was not pressed | A line that mentions the kill switch always goes by the kill-switch rules first; the loose rule for questions about one item now comes after every rule that acts |
| medium | An sshd configuration piece that could not be read was treated as empty, so "a password opens it" could be reported as "keys only" | Files are read one by one in sshd's order; an unreadable piece makes the answer "could not be read"; keyboard-interactive login and AuthenticationMethods are understood |
| medium | The exception added to the refusal gate in this round, for questions about noticing or preventing, let other lines slip through | The exception was taken back. The refusal gate is, character for character, what it was before this round |
| medium | The clock for "how long updates have waited" did not restart when updates were installed between two checks, and an unreadable count of waiting updates was taken as none | An install restarts the clock; an unreadable count is graded "could not be read" and said so |
| medium | The canary item was graded by how many folders were listed, not by where canaries were actually on watch | Graded from what the record holds; every folder that is not watched is named with the reason |
| medium | Classifying by process name missed real cases: Node 24 shows up as MainThread, and services of other accounts have no name | For processes of your own account the program's file name is read instead; when a listener open beyond this machine has no readable name, the check no longer says "no remote login" |
| medium | Inside WSL only the Linux side was read, yet the check said "this computer" and graded it fine | The three items concerned say that only the Linux side was read, and remote login is graded "could not be read". Merging in the Windows side is left as the next step |
| medium | A finding reported first by the server's own watch reached you without its subject, with the wrong wording, and could be lost on the way | The facts carry the subject; while the server has not restarted the original wording is used; a finding is removed only after a page has shown it |
| low | The answer to 「现在有没有异常」 (is anything wrong right now) left out the canary reading | Added |
| low | For a snapshot that did not match its manifest the terminal gave the opposite explanation; a row written to the ledger between the backup and the drill made the drill fail | That sentence is used only where it applies; rows are counted in the snapshot |
| low | Resetting the canary files in the terminal could be taken for a trip by the server's watch | A reset empties the record before touching any file; a first planting writes the record before the files |
| low | The rule for "the canary file was touched" fired on words that only happened to appear | The change has to follow the canary file in the same clause; in English the noun has to be a file |

The four minor ones were fixed as well: when the mode of `.env` cannot be read, the check no longer says "only your account can read it"; a comment at the end of a line in `.env` is no longer taken as part of the value; a request refused by the limiter also carries the front guard's self-description; the row keys of the port table no longer repeat.

The third verification round worked along four lines: chat routing, the watch, the host readings, and a review of the whole. What it pointed out, by kind:

- **Routing.** A comma could separate "don't" from 「松开杀开关」, and the switch was released; the rule added to stop such releases in turn kept some lines from pressing that should have pressed; the word for "photos" made ordinary talk about tidying photos count as an incident; "the backups are kept encrypted" led to a cut at once; 「不放心」 (uneasy) was read as 「放心」 (at ease); a few fixed item names started the check when they merely appeared in a long sentence. The fixes: a release is judged on the whole line, pressing stays as it was and yields only to a negation right at the verb, a question or a supposition; every cue added in this work only asks; an item name has to be the whole line.
- **The watch.** One finding was handled per reading, so a burst of failed sign-ins was gone before its turn came; canary files were claimed per folder, so a second folder that was hit could not be named; "said once" under the kill switch was said again after a restart; the count of findings let go was subtracted twice on acknowledgement; names read back from a state file were spoken as they stood. The fixes are in 4.3.
- **Host readings.** When `.env` had already been committed, listing it in `.gitignore` changes nothing, yet the check said "fine"; a long run of blank lines in a settings file made the parser very slow; a port listing that failed was taken for "nothing listens"; the check in the terminal read the settings differently from the server. The fixes: git itself is asked; the parser works line by line, in linear time; a failed reading is "could not be read"; the terminal uses Next's own loader.

After the fixes, the sentences the verifiers had written to break the rules were run again: of 187 lines that are not orders, none releases the kill switch (the version before this work releases on 112 of them); 33 of 34 orders to release are heard; of 6888 lines that used to press, none is lost; of 77 harmless lines, none leads to a new cut; of 42 reports, 3 are handled at once, 39 are asked about first and none is missed (3 were heard before). Those sentences were written by someone who had read the rules, so these numbers are not held-out scores.

The last live run, on 2026-12-01, found one more that none of the three rounds had touched: when a canary file had already been cut and announced and the kill switch was then pressed, the next reading said it again as a finding that was "waiting", adding "it will be cut after the release", although that cut had long been made. The fix: a finding still in its quiet period is not said again while the kill switch is on. And while the example sentences of this page were being checked, 「松开杀开关，再按下」 turned out to release; that was fixed as well.

What the reviewers confirmed as sound: keys are reported by name only, and their values reach no log, ledger or reply; text from the chat cannot reach SQL or a file path; deletion happens only in the explicit terminal commands; the list of actions has not grown; the check connects to no other machine.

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
- **Process names are readable only for your own account.** On Linux, processes of other accounts show no name, and classification falls back to the port number. A listener that is open beyond this machine and has no readable name, or a name the lists do not know, is ranked near the top and makes the remote-login item "could not be read": Athena cannot say whether it is a way to log in from elsewhere.
- **The patch reading does not match vulnerability identifiers.** Athena does not know which update fixes a vulnerability that is being exploited, so it uses "how long it has waited" instead. There is no patch reading yet on Fedora, RHEL or macOS.
- **The scope of a credential cannot be seen.** What a key may do at the provider cannot be read from this machine. A key whose value contains `$` is rewritten by Next as a variable, so the check run from the terminal cannot compare it against the page and says so; the check run from the chat uses the value the server really holds. A value shorter than 6 characters is too short to compare, and the check says that too. Outside a git repository, "could this be committed" can only be judged from the text of `.gitignore`.
- **The backup covers Athena's ledger only.** Backing up the whole computer is yours to do. "Same disk" is judged by device number; network drives and cloud-synced folders cannot be told apart.
- **Canary files are a tripwire.** See 4.4.
- **The limits and the cross-site refusal stop requests that come in through the interface, not processes on this computer.** Athena listens on this machine only, so every request comes from the same address and the limits are in effect global. Another process on this machine can fill the control allowance and keep you from releasing the kill switch for a while; engaging it is not affected. Such a process could also simply stop Athena.
- **The cross-site refusal relies on the browser marking where a request comes from.** Current browsers send `Sec-Fetch-Site` with every request. A cross-site read (not a write) from an old browser that does not send it is still counted.
- **Saying "press the kill switch" in the chat uses the ordinary write allowance.** When that allowance is used up, use the button in the top right corner of the page.
- **When the state folder has been tampered with, a name nothing vouches for is not spoken, but the finding still is.** If a waiting entry was written by someone else, Athena does not say the name in it, yet it still says, in its own fixed sentence, that there is a finding of that kind. The most this achieves is one fixed sentence too many.
- **At most five findings of the watch are kept.** Any beyond that are let go and counted, and the details are in the audit ledger. After a restart, what is said is the sentence rebuilt from the facts, shorter than the original wording.
- **Inside WSL the check reads the Linux side only.** The Windows side's own ports, Remote Desktop and system updates are not in the readings; the three items concerned say so, and the remote-login item is graded "could not be read". To see the Windows side, run Athena on Windows. Putting both sides into one table is the next thing to build.
- **The SSH reading comes from reading the configuration files, not from asking sshd itself.** A `Match` block that holds for everyone (`Match all`, or one whose every pattern is `*`) counts as the general setting; one that turns passwords back on for some users is pointed out separately. Only the stock form of `Include` is followed; any other form, a piece that cannot be read, or an `Include` inside a `Match` block gives "could not be read". Options given to sshd when it was started cannot be read; and if what listens on port 22 is not the system's own sshd, Athena does not answer from this configuration.
- **How long an update has waited is counted from the first time Athena saw it.** Every waiting update has a clock of its own. The check runs only when you ask, so the number of days is usually lower than the truth.
- **One kind of defender's question is still refused by mistake.** Asking 「诱饵文件为什么能发现入侵」 (why can a canary file detect an intrusion), for example. That is how it worked before. Loosening it was tried in this round; the review showed that other lines could then slip through, so the change was taken back.
- **The headless watch needs the server running.** With the computer off or Athena not started there is no watch. A server started with `npm run dev` runs in development mode: its memory only grows, and after some days it stops by itself and the watch with it (five and a half days when measured). To leave it running, use `npm run serve`.
- **The routing rules are word lists, and the range of typed reports they recognise is still narrow.** Of the 12 reports in the third held-out set, 5 were heard; after those wordings were added, 7 of the 12 in the fourth set were. The 5 that were missed are again wordings not seen before: several accounts that "all received sign-in alerts from elsewhere", files "being deleted batch after batch", several things "touched almost at the same time, with their settings changed", an English line about a backup drive that "shows empty", and "password reset mails everywhere". Every round of additions is followed by a blind set that brings up new wordings; that is what a word list is. A miss goes to the ordinary chat; it does not run anything by mistake. And the real traces of ransomware are found by the watch looking at the canary files itself, not by what you type.
- **A request for the check can be misheard too.** In the fourth set, 「来个基本对策的全套检查吧」 (give me the full check of the basic measures) was not heard as a request for the check, and 「数据保留期限一般是怎么规定的？」 (how are retention periods usually set?) made the expired-data reading run once (read-only, nothing is changed). The two from the third set (the short name 「基本功」, and patching a coat) have been fixed.
- **For requests against somebody else, the deterministic gate knows only named tools and a few wordings.** See section 11.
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
