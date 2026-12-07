# Playbooks: one threat report in, four answers out (2026-12-01)

[中文](THREAT-PLAYBOOKS.zh.md) · English · [日本語](THREAT-PLAYBOOKS.ja.md)

This page does two things. First, it reads the two articles Microsoft published in November 2026 and the public documentation of Microsoft Perception, and says which parts of its architecture, functions and limits can be looked up and which cannot be known from outside. Second, it explains what Athena gained from those public descriptions, how it was built and how it was tested.

Two things were added. One is the **playbooks**: given a threat report, Athena answers four questions in turn: what did the attacker do, am I exposed, can I detect it, what do I fix first. The other sits at **Athena's own door**: decoy addresses, slow answers and a fake credential, plus recognising the default user agent of an attack framework and the look of a program trying paths in bulk. There is also one playbook that needs no report and puts a finding of the watch back into its context.

The boundary is what it was. The fifteen signed actions are unchanged and there is no sixteenth. No offensive tool was brought in. Athena does not connect to or probe other machines, and every station only reads. Athena is an independent open-source project with no connection to Microsoft, and it uses none of Microsoft's code, prompts, page text or branding.

If you only want to use it, go to section 5. The research is dated 2026-12-01; the parts on features and tests were checked against the code as of 2026-12-02.

## 1. Where this started: two articles, and a summary that merged them

- **Article B, 2026-11-25**: "What defenders need to know about ARTEX, the agentic AI framework threat actors abuse", by Microsoft Threat Intelligence. What ARTEX is, who uses it, what a defender can see, and what to do.
- **Article A, 2026-11-29**: "Defending against ARTEX with Microsoft Perception", by Microsoft's security research team. It runs two threat reports about ARTEX through Microsoft Perception and shows one report going in and an exposure verdict, detections awaiting review and ranked fixes coming out.
- This work started from a Chinese summary that merged the two into one. In fact the two runs are only in article A; the background on ARTEX, the two default user agents, the signs on a host, the deception measures, the mitigation list and the names of the Defender alerts are all in article B. They are cited separately below.

What article B gives a defender:

- ARTEX was released in July 2026 as an AI penetration-testing framework; its source was taken down in October and forks still circulate. It plans from goals and has workers with a real shell and real tools carry the plan out. By default it "does not take any measures to obfuscate its malicious activity".
- The article names six actors: Storm-0940, Storm-3358, Onyx Sleet, Pearl Sleet, Crystal Typhoon and Salt Typhoon. Its figures: more than 151,000 failed sign-ins in one password spray, peaking at 2,900 a minute; privileged access in under three hours in several intrusions; five minutes from finding a secret in a public repository to reading data out of a key vault.
- Two default user agents: `artex-enrich/*` and `norma/*`. The article itself says actors change their source address and user agent, so these alone are not enough, and that the defaults of tools such as curl, Wget and python-requests are common in legitimate automation.
- What lasts is behaviour: bursts at machine speed, retries of variants of one technique, several attack chains in parallel, and a new path after containment.
- Signs on a host: a web server process starting a shell; new or changed script files in web-reachable or upload folders; short-lived web shells with names that count up; rapid reads of `/etc/shadow`, `.env`, configuration files, private keys and cloud credential files; outbound requests to webhook or file-sharing services.
- The article describes several hunting thresholds (only the thresholds are noted here; no query was copied): a web server process running 10 different commands in 5 minutes; 3 or more script files written into a web root in 10 minutes; 3 or more kinds of secret files touched in 10 minutes; one source asking for 100 or more different paths in a minute with 50 or more client errors among them; one identity adding a credential and being granted a role within an hour.
- Deception: honeypots, decoys, tarpits, fake wins and honeytokens. Microsoft says that in its testing these reduced the attack traffic that reached real assets and gave high-confidence signals.
- It ends with 30 MITRE ATT&CK technique ids.

The two runs of article A are in 2.6.

## 2. Research: what Microsoft Perception makes public

### 2.1 What was read and what was not

| Material | Status |
| --- | --- |
| Article A and article B | Read in full |
| The agentic-security section of Microsoft Learn: overview, agents, playbooks, application card, concepts, sessions, session details, supervision, chat, agent categories, the Recon Agent and its setup, the Threat Intelligence Agent, the Detection Authoring Agent, the Posture Prioritization Agent, the Triage Agent, the Attack Investigation Agent, the Identity Risk Reduction Agent, MCP, integration scenarios; about twenty pages | Read |
| One Microsoft Tech Community post written for platform teams | Read |
| The six figures published with article A (the launch dialog, a completed session, the at-a-glance figures of the two runs) | Viewed |
| On Learn: getting started, the dashboard, the Web App Pen Test Agent, red-team considerations, the MCP tools reference, three MCP client how-tos | Not read |
| The web page that holds the Chinese summary | Its text could not be read by an automated fetch (the page is rendered by script); the pasted text was used |

### 2.2 The architecture, as the public documentation gives it

- **The product**: article A calls it "a multi-agent system that drives security outcomes". It lives in the Defender portal, with areas for a new chat, sessions, agents, playbooks and insights.
- **Agent**: "An autonomous or semi-autonomous software entity that can reason, use tools, and perform tasks". Each agent has its own Microsoft Entra Agent ID and role assignment, with least privilege, and does not borrow the user's permissions.
- **Playbook**: "A reusable, agent-driven set of actions for a specific security objective". Preset by Microsoft; the list is read-only and custom playbooks cannot be made in this release; some need an input; all the agents a playbook uses must be enabled; every one can be started by hand, some also by an automation rule or a schedule.
- **Session**: "the record of an agent interaction", holding activity, decisions, inputs, outputs, approvals and human interventions.
- **Hand-off**: "each agent's output can become a structured input for the next agent in sequence".
- **Models**: Azure OpenAI large language models from Foundry Models. Which ones, the documentation does not say.
- **Categories**: the red team (simulating an attacker to expose weaknesses) has the Recon Agent and the Web App Pen Test Agent; the blue team (detect, triage, investigate) has Triage, Threat Intelligence, Attack Investigation and Detection Authoring; the green team (remediate and harden) has Posture Prioritization and Identity Risk Reduction.
- **Four ways in**: the chat (which picks a playbook, fills in the inputs and shows a playbook card), running a playbook directly, running a single agent, and automation rules.
- **MCP**: preauthorised external MCP clients can discover playbooks, start analyses, inspect sessions and fetch summaries and Markdown reports.

### 2.3 The ten preset playbooks

| Playbook | Agents it uses | Does Athena have a counterpart now |
| --- | --- | --- |
| Protect against a threat | Threat Intelligence, Recon, Detection Authoring, Posture Prioritization | Yes |
| Extract threat intelligence | Threat Intelligence | Yes |
| Detect emerging threats | Threat Intelligence, Detection Authoring | Yes |
| Identify attack paths | Recon | Yes |
| Plan for posture remediation | Posture Prioritization | Yes |
| Triage alert | Triage | In part: Athena has no alert queue like Defender's, but its watch has findings of its own. "Look into the watch's findings" does the same kind of job for them, without a verdict of true or false (see 5.2) |
| Investigate attack | Attack Investigation | In part: the same. The timeline, the findings around it, the techniques and what to check first come from Athena's own ledger only, not from incident data across the devices of a tenant |
| Assess identity risks | Recon | No: it reads Entra identities and permissions |
| Reduce credential phishing risk | Identity Risk Reduction | No: the same, and it creates Conditional Access policies |
| Close identity attack paths used in your environment | Identity Risk Reduction | No: the same |

Public material gives two orders for the four agents inside "Protect against a threat": the runs of article A go Threat Intelligence, Recon, Detection Authoring, Posture Prioritization; the playbook table and the Tech Community post swap the last two. Athena uses the order of article A, because the ranking needs to know which techniques nobody can see, and that is an output of the detection station. Article A says the playbook answers three questions: "Am I exposed? Can I detect it? And what should I fix first?"

### 2.4 The four agents: what the documentation says of each

| Agent | Input and output | Limits the documentation states itself |
| --- | --- | --- |
| Threat Intelligence Agent | The input is the address of a threat intelligence article (external addresses only from allowlisted domains), a threat actor profile or a report. The report has seven parts: summary, actor profile, extracted indicators (IP addresses, domains, file hashes, URLs, email addresses), ATT&CK mapping, relevance to the environment, KQL hunting queries, and defensive recommendations ranked by impact and feasibility | Read-only permissions only |
| Recon Agent | Read-only attack-path reasoning over Azure resources, Entra identities and permissions: "a read-only, point-in-time assessment based on live data". It returns paths, evidence, choke points and remediation guidance | It does not exploit, run payloads, change resources or deploy detections. "A run with no findings doesn't establish that the environment is secure." "A potential attack path isn't proof that an attacker has used it." |
| Detection Authoring Agent | The report has four parts: summary, coverage matrix, proposed detections, existing similar detections. Each proposal carries a query, frequency and lookback, severity, techniques, an estimate of alert volume, known benign sources, tuning advice and limitations. It is replayed over up to 14 days of data (7 or 3 for large volumes; "Three days is the minimum") and labelled "Ready to deploy" or "Requires tuning" | It only recommends: "never creates, enables, or modifies detection rules in your tenant". "Ready to deploy" is "an estimate, not automatic deployment". A table without data is reported as "a telemetry gap" |
| Posture Prioritization Agent | "an explainable, prioritized action plan based on risk, exploitability, exposure, asset criticality, and available signals". Each row has the risk and its priority, impact and likelihood, affected assets, why it is ranked there, and recommendations | Read-only. "If a value is unavailable, do not interpret it as low risk." "Results may vary between runs." |

### 2.5 Sessions and supervision

- A session has one of five statuses: In progress, Waiting for input, Completed, Ended with Failures, Stopped. A stopped session cannot be resumed; what it had produced is kept.
- When an agent stops and waits for a person, it wants an approval (the examples are disabling an account and isolating a device), more information, or guidance. The person can choose Approve, Reject (the agent skips that step and goes on) or Suggest an alternative.
- The page of a completed session has three columns: activity and chat on the left, the open report in the middle (under the banner "AI-generated content may be incorrect. Check for accuracy."), and on the right the contents: overview, tasks, inputs, outputs. Each of the four agents produces one Markdown report.

### 2.6 The two runs of article A

Both were made in Microsoft's own simulated tenant. The article says the results "reflect this tenant's configuration, not the source of the intel".

| | First run: an activity profile inside Defender | Second run: a security vendor's research article |
| --- | --- | --- |
| Threat intelligence | The actor Storm-3358; 11 ATT&CK techniques; 8 campaign addresses; 2 hunting queries | 13 techniques; 5 campaign addresses; 20 user agents; because user agents are noisy, the hunting guidance turns to behaviour |
| Recon | 183 internet-facing candidate resources; upload or request-forgery flaws could not be confirmed from configuration alone; the candidates are Function Apps that accept anonymous calls, an upload operation that needs no subscription, and public storage containers | 7 public workloads with managed identities, each assumed compromised and its identity followed: 1 high, 2 medium and 4 low impact paths. Configuration data only: "Nothing was exploited." |
| Detection | 9 detections covering all 11 techniques; 3 rated ready to deploy (a web server process starting shells, executable files written into web roots, a password spray followed by a successful sign-in) and 6 needing tuning | 8 detections covering 12 of the 13; a replay over 14 days of demo data had no hits, which the article says "primarily shows that the queries run without generating obvious noise rather than proving they are ready to deploy"; a catch-all rule was turned down |
| Ranking | Verdict "exposed"; 7 risks | Verdict "significantly exposed"; 19 risks |

### 2.7 What cannot be known from outside

- The product's code, its prompts, which models it uses and how the agents are orchestrated are not public.
- The text of the proposed detections and hunting queries is not in the article, only what each one is about.
- By what formula the ranking is made, and by what rule a tenant is called "exposed" or "significantly exposed": only the factors are public (severity, exploitability, active exploitation, internet reachability, asset criticality, attack-path context).
- How long sessions are kept, whether they can be edited or deleted, and which actions count as high-impact and need approval are not stated on the pages read.

## 3. How far the "reverse engineering" went

The request included reverse engineering the architecture, code and functions of Microsoft Perception and replicating them in full. Stated plainly: **at the level of code this was not done, and cannot be.**

- Microsoft Perception is a hosted service inside the Defender portal that needs a customer sign-in. There is no installer to download, and its code runs on Microsoft's servers. So there is no artifact that can be obtained lawfully, and therefore nothing to decompile. No sign-in was bypassed, no page behind a sign-in was scraped, and nothing was decompiled.
- What could be done is a **clean-room alignment of function**: read only the public documentation and articles, write down what goes in, what comes out, in what order and within what limits, and then write code of our own that does the same job. Every line of section 2 can be found on a public page.
- Athena's implementation differs in principle: Perception's agents are large language models; Athena's four stations are deterministic code and use no model (see section 8). So this aligns function and flow. It is not a copy.

Where each of the two tools was used:

| Tool | What it did | What it could not do |
| --- | --- | --- |
| [REA](https://github.com/morluto/rea) (Reverse Engineer Anything, 7.0.0) | Version 7.0.0 was installed beside the existing 6.8.0 (it needs Node 22.23.4 or later, so a separate Node 24 was installed and the system's Node was left alone). It was used on the one place where an artifact is at hand: the ARTEX archive on this repository's `main` branch. It took a static inventory of 894 members and confirmed in the source that the two default user agents named by article B exist and behave as the article describes (one short request, no redirects followed, the connection not kept, only enough read to get the page title). Nothing in the archive was ever run | A cloud service without an artifact gives it nothing to analyse |
| [craft-anything](https://github.com/storytold/craft-anything) (0.6.1, clean-room mode) | It opened the public pages in a fresh browser with no sign-in, recorded an evidence id for every finding, and produced an investigation report: ten findings, each marked "seen it", and five questions without an answer (those of 2.7, plus the two orders) | A browser that is not signed in sees only public pages; it cannot see inside the service |

## 4. Alignment: each part of Perception, and what it is in Athena

| Perception (public documentation) | Athena | Deliberate difference |
| --- | --- | --- |
| Preset playbooks in a read-only list | The six playbooks in `PLAYBOOKS`, written in code | Only the ones that can land on one personal computer (see 2.3) |
| Agent: an identity of its own, least privilege | Station: a read-only module. It runs as your account, never elevates and calls no remote service, so it needs no identity of its own | No model is used |
| Threat Intelligence Agent | Station one, `threat-intel.ts` | Takes text only, no address; produces no KQL, because Athena has no tables like Defender's |
| Recon Agent | Station two, `recon.ts` | Reads this one computer, not a cloud tenant |
| Detection Authoring Agent | Station three, `detect.ts` | Drafts are in Sigma format; the replay uses this computer's own logs; two more ratings, "log missing" and "not rated" |
| Posture Prioritization Agent | Station four, `posture.ts` | The rules for the score and the verdict are written in the code and in the report, and can be checked by hand |
| Triage Agent, Attack Investigation Agent | One more station, `investigate.ts`, and the playbook "look into the watch's findings" | Its subject is the findings of Athena's own watch, not Defender alerts; there are only three assessments (a single one, repeated, several together) and never "true positive" or "false positive" |
| Session: five statuses | Two tables, `PlaybookSession` and `PlaybookStep`; three statuses: in progress, completed, done with one station failed | No "waiting for input" and no "stopped": a session takes two or three seconds, and nothing in it needs a person's approval |
| Approval: Approve, Reject, Suggest an alternative | The drafted detections go into the governance list as **one pending proposal**. Approving it records that you have looked; nothing is switched on | There is no action to approve, so there is no "suggest an alternative" |
| Agents hand structured output to each other | The output of each station (JSON, kept in `PlaybookStep.output`) is the input of the next | — |
| A way in through the chat | The chat knows the playbooks by name: 「防护剧本」 (playbooks), 「盘点攻击路径」 (list the attack paths), 「上次的剧本」 (the last playbook) | The report itself does not come in through the chat (see 5.4) |
| MCP server | Not built. There is an interface on loopback only, `GET/POST /api/playbook` | — |
| Automation rules and schedules | Not built; started by hand only | — |
| The red team's Web App Pen Test Agent | Not built and will not be: Athena tests nobody | — |
| The deception measures article B recommends | Athena's own door: decoy addresses, slow answers, fake pages, a fake credential (see 5.3) | Only on Athena's own port; it does not set them up for your other services |
| The "AI-generated, may be incorrect" banner on reports | Every report ends by saying it was read from words, sentence patterns and configuration, and may miss things or read too much | — |

## 5. What is new

### 5.1 The six playbooks

| Playbook | Its name in the terminal | Needs a report | Stations, in order |
| --- | --- | --- | --- |
| Protect against one threat report | `protect` | Yes | Threat intelligence → recon → detection → ranking |
| Read a threat report only | `extract` | Yes | Threat intelligence |
| Draft detections from a threat report | `detect` | Yes | Threat intelligence → detection |
| List the attack paths | `paths` | No | Recon |
| Rank the fixes | `posture` | No | Recon → ranking |
| Look into the watch's findings | `investigate` | No | Investigation |

"List the attack paths" and "rank the fixes" have no report to go by and treat every kind in the technique table as possibly in use, so every kind of thing gets looked at.

### 5.2 What each station does

**Station one, threat intelligence: what did the attacker do.** It reads the text you gave and nothing else: not this computer, not the network, and no model is asked.

- At most 400,000 characters are read; what lies beyond is not, and the report says so.
- It reads out **actors** (by the forms security vendors use for names, such as `Storm-` plus four digits, a Sleet, a Typhoon, APT plus a number), the names of **tools**, **indicators** and **ATT&CK techniques**. A likeness is not enough: "Heavy Rain" is not an actor, and a tool name that is also an ordinary word (sliver, nuclei) counts only when it is written as a name, stands beside another tool, or begins a list line that defines it.
- There are eleven kinds of indicator: IPv4, IPv6, domain, URL, MD5, SHA-1, SHA-256, email address, user agent, vulnerability id, file path. Private addresses do not count, and a version number (`kernel 5.15.0.91`) is not read as an address. A domain or URL is an indicator only where the report wrote it so that it cannot be clicked (`hxxp`, `[.]`): a link left as it is, is the report citing a source. A user agent is taken only where the report says it is one (on a line that mentions user agents, or in a cell under such a heading), or where it is written as `name/*`; a protocol or a port such as `HTTP/1.1` or `tcp/22` is not one.
- A technique has one of two origins, and the report keeps them apart: **stated by id in the report**, or **read out of a description** (with those few words of the original attached). Athena's technique table has 66 entries whose ids, names and tactics come from MITRE's published data (Enterprise ATT&CK 20.1) and were not typed by hand. An id that is in the report and not in the table is listed and not interpreted. The part of a report that says what to do about it (recommendations, mitigations) describes the defence, and descriptions there are not read as the attacker's techniques; an id the report says it "did not observe" does not count either.
- Each technique maps to one kind of "thing on the defender's side" (a listener open beyond this machine, a password login, a web root, files that hold secrets, a backup, a cloud tenant and so on, nineteen kinds). That is how the next three stations get from "the report says T1110.003" to "what on this computer could a password spray reach".
- Every value taken from the article is cleaned before it is written into the report: addresses of any scheme so that they cannot be clicked, image and link syntax pulled apart, and the control characters a terminal would act on removed. The name of the session is cleaned the same way, because it appears in the chat, the terminal and the governance list.
- A text from which neither a technique nor an indicator can be read fails this station, and the stations after it do not run. A name that looks like an actor's is not enough.

**Station two, recon: am I exposed.** It reads this one computer's configuration at this moment. It connects to no port, sends no packet and tries nothing.

- What it reads: the system's own list of listening ports (the same reading the basics check uses); the names and modification times of script files in five common web roots (at most three levels of subfolders, links not followed); whether the process table shows a shell started by a web server process; the permissions of the system's password file; the names and permissions of private key files in `~/.ssh`; whether nine kinds of credential files of cloud and developer tools exist in the home folder; and from the basics check, the items on remote login, credentials, patches, backup, canary files and the watch. The contents of files are never read. The check is asked to look only: it plants no canary file, starts no clock for a waiting update, and leaves no file behind.
- It returns three things. **First, a comparison**: for each kind of thing the report's techniques need, whether this computer "has it", "does not have it", "could not be read" or "is not on this computer", with what was read. A reading taken by half (the process table was not read, or a web root is there and its files could not be listed) is "could not be read", not "does not have it". **Second, candidates to look at first**: listeners open beyond this machine, a shell started by a web server, new scripts in a web root with names that count up, private keys other accounts can read, remote login by password alone. **Third, paths under the assumption of takeover**: for each listener open beyond this machine, supposing it were taken over, what could it reach. Running as your account, open on all network interfaces, with secret or credential files to be found: high. Open to the local network only, or opened by someone who cannot be read: medium. No such files found: low. Where the credential files were not all read, a path is not rated low.
- Whether it can really be broken into is never marked as confirmed: configuration cannot confirm that. Every report ends with the limits of the reading, one of which is that it does not replace an authorised penetration test.

**Station three, detection: can I detect it.** It sets the report's techniques against what Athena already watches, drafts detections for what is not covered, and replays them over this computer's own logs.

- **What Athena already watches** comes to nine things: the four readings of the watch (failed sign-ins piling up, a credential or SSH key changed, a new scheduled task, a new start-up item), the canary files, and the four signs at the door (see 5.3). They count as "already watched" only while the part that does the watching is running: with no reading of the watch in the last day, or no record of the door yet, the coverage table says "would see it, but is not watching now".
- **The detections it can draft** are nine, and each appears only when the report uses a technique it answers:

| Draft | Log it needs | Can Athena replay it on this machine |
| --- | --- | --- |
| A web server process starts a shell | Process start log | No |
| A script file is written into a web root | File write log | No |
| Several kinds of secret files read within a short time | Process start log | No |
| Passwords tried against several accounts, then a success from the same source | System sign-in log | Yes |
| Many different accounts fail to sign in within one minute | System sign-in log | Yes |
| The default user agent of the attack framework in your own web log | Web server access log | Yes |
| One source asks for a hundred different paths in a minute, more than half of them errors | Web server access log | Yes |
| A server program sends requests to a webhook or file-sharing site | Outbound connection log | No |
| A credential is added and a role granted within the hour | Cloud audit log | No: Athena reads no cloud tenant, and this is a draft for you to take there |

- Each draft states what to look for, which log it needs, how often to look, which techniques it answers, what would trip it in ordinary use, how to tune it and what it cannot see, with a rule in Sigma format attached.
- **There are four ratings.** "Log missing": this computer does not have the log it needs, or Athena cannot read it. "Not rated, yours to look at": the log is there but there is no way to replay, or it covers fewer than three days. "Tune first": the count scaled to fourteen days is above this computer's own reference line. "Estimated ready": it is not. The reference line is how many findings Athena's own watch made in the last fourteen days, and never less than 3.
- For a draft that was replayed and never fired, the report says: this shows only that it is not noisy here, not that it would catch anything.
- A rule that would fire on the default user agent of ordinary tools such as curl or Wget alone is **not drafted**, and the reason is given.
- No draft is ever switched on. They go into the governance list as one pending proposal, and running the same report again does not add a second one.

**Station four, ranking: what do I fix first.**

- Its material is the items of the basics check, the candidates of the recon station, and "techniques in the report that nothing here can see" (counted as one item of its own, the blind spot).
- Score = impact (1 to 3) × likelihood (1 to 3); plus 3 when the report's techniques use it; plus 1 when it lies on a path rated high.
- The verdict counts only the risks the report's techniques use: one at 12 or more and three at 9 or more is "significantly exposed"; one at 9 or more is "exposed"; otherwise "no exposure found in what was read". Without a report every risk counts and each line is 3 lower. When the ports or the basics check could not be read and nothing reaches a line, there is no verdict: an empty list from a machine that was not read says nothing.
- Items that could not be read are listed in a part of their own, headed "could not be read (not to be taken as low risk)".
- The rules for the score and the verdict are Athena's own, not Microsoft's. They are printed at the end of every report.

**One more station, investigation: what happened around this finding.** It is not on the line above and makes a playbook of its own.

- It reads Athena's own audit ledger only. Not this computer, not a log, not the network.
- It takes the watch's latest finding (when one reading made several, the one that says the most; or the row of the ledger you name) and lists: what else the watch reported within a day before and after; how often each kind was reported in the last fourteen days; which techniques would leave such a sign; what to check first; and whether Athena cut at the time or only said it once.
- There are only three assessments, by a rule that is Athena's own: findings of two or more kinds within a day of it are "several together"; otherwise the same kind three or more times in fourteen days is "repeated"; otherwise it is "a single one".
- It never says "an intrusion" or "a false alarm". The ledger holds a time, a kind and a count, and no task name, account name or source address; that is not enough for such a verdict.

### 5.3 The door: decoy addresses, slow answers, a fake credential

`scripts/serve.cjs` is the one door every request uses. One more step was added, after the cross-site refusal and before the request limits (`scripts/door-watch.cjs`):

| What is seen | How it is answered | What is noted |
| --- | --- | --- |
| A request for a decoy address. There are 25, all addresses no Athena page uses and automated scouting asks for first: the kinds of `/.env`, `/.git/config`, `/wp-login.php`, `/admin`, `/api/v1/users`, `/graphql`, `/server-status` | After 2 to 6 seconds, a page that looks like something and is worth nothing (a fake settings file, a fake sign-in form, a fake user list, a fake server status), without Athena's header in the answer. At most 8 are held at once; beyond that, or beyond 120 in a minute, the answer is a plain 404 | The sign "decoy" |
| The fake credential from the fake page turns up in a later request: in the address, in `Authorization` (Bearer or Basic), `Cookie` or `x-api-key`, or in a form posted to a decoy address. The half of it that the fake settings file shows as a password counts too, in any letter case. The string differs for every installation | The request is handled as usual | The sign "fake credential used" |
| A user agent that starts with `artex-enrich/` | 403. When it asks for a decoy address, it is held with the fake page all the same | The sign "default user agent of the attack framework" |
| A user agent that starts with `norma/` (the default of a web-fetch tool in an agent SDK, carried by more than this one framework), or the default of an ordinary tool such as curl or Wget | Handled as usual | Counted only; not a sign |
| Within any sixty seconds, 100 or more different paths with 50 or more of them answered by a client error | Handled as usual (the request limits still apply) | The sign "paths tried in bulk", once for the same sixty seconds |

- **Not a word of the caller's is kept.** The record is `door-watch.json` in the state folder, and holds only totals per day, the count and last time of each of the four signs, and the fake credential. The paths, addresses and user agents a caller sends are not stored, so nothing a caller writes can end up in front of you.
- **Your allowances are not spent.** A decoy request is answered before the request limits, so hammering a decoy address cannot use up the allowance of the buttons on the page.
- **Writing to disk is bounded.** The record is a few hundred bytes and is written at most once in five seconds.
- **What is read back is checked.** The record sits in a folder other programs can write. Before it is read, it has to be a regular file of a record's size; days in the future, figures beyond reason and times that have not happened yet are not taken in.
- **How a sign becomes a finding.** The once-a-minute watch reads the record, and each sign not yet said is one finding. One kind of sign counts once an hour; a sign nobody read at the time (the computer slept, the server was down) is still said at the next reading, with the time it happened. It goes through the same steps as any other finding: recorded first and said after, a cut on the demo ledger, one row in the audit ledger. "Fake credential used" lands on the existing "isolate the inbound channel" and pauses outbound model calls for 10 minutes. The other three land on the existing "raise honeytoken density (count only)" and do not pause the model calls: any web page in your browser can set them off, and they must not be a way to switch a hosted model off. No action was added, and nothing on this computer is changed. While the kill switch is pressed it is said and no cut is made; the cut follows the release.
- **It can be turned off.** Set `ATHENA_DECOYS=0` in `.env` (or in the shell): counting and findings go on, the fake pages and the 403 are off. The record says for each sign whether the door answered or only counted, and the sentences follow it.

### 5.4 How to use it

The console's left column has a new page, 「防护剧本」 (playbooks, `/playbooks`): choose a playbook, paste the text of the report, press 「开始」 (start). At the top are four columns at a glance, one per station; below, the four full reports can be opened; at the bottom are the sessions so far.

In the terminal:

```bash
npm run playbook -- protect report.txt        # one report in, four answers out
npm run playbook -- protect - < report.txt    # read from standard input
npm run playbook -- extract report.txt        # read the report only, not this computer
npm run playbook -- detect report.txt         # read the report and draft detections
npm run playbook -- paths                     # no report: list the attack paths
npm run playbook -- posture                   # no report: rank the fixes
npm run playbook -- investigate [ledger id]   # no report: look into the watch's latest finding
npm run playbook -- sessions                  # the sessions so far
npm run playbook -- show <session id> [station]   # the reports of one session
```

`--title "name"` names the report, `--out folder` also saves the four reports as Markdown files, and `--dry` writes nothing to the ledger. A playbook that reads this machine, when run from the terminal, asks Athena's own port once whether the front guard is running (as `npm run basics` does); it sends no other request.

In the chat:

| You say | What Athena does |
| --- | --- |
| 「防护剧本」 (playbooks), 「威胁防护」 (threat protection) | Explains how to use them and shows the last session at a glance |
| 「盘点攻击路径」 (list the attack paths), 「看看攻击路径」 (look at the attack paths) | Runs the playbook that needs no report and answers at a glance |
| 「上次的剧本」 (the last playbook), 「最近的防护剧本的结果」 (the result of the latest playbook) | Shows the last session at a glance |
| 「调查发现」 (look into the finding), 「调查一下刚才的那件发现」 (look into the finding just now) | Runs "look into the watch's findings" and answers at a glance. It reads Athena's own ledger only |
| A longer sentence that merely contains these words | Not a command; it goes to the rules that were there before |

**The report does not come in through the chat.** A threat report names attack tools, and the chat's refusal gate refuses any line that carries those names. The gate was not widened for the playbooks, so a report goes in through the page, the terminal or the interface.

**Athena does not fetch addresses.** Given an address, it asks you to paste the text of the article. An address in a report is something to defend against, not something to visit.

The local interface (it accepts this computer only: Athena's own page or a local tool): `GET /api/playbook` lists the playbooks and sessions, `GET /api/playbook?id=…` returns one session with its reports, and `POST /api/playbook` with `{ playbook, text, title }` starts one.

## 6. Principles

1. **Every station only reads.** It reads the text you pasted and this computer's own configuration and logs. It connects to no other machine and changes no setting. Apart from the record of the session in the ledger and the one pending proposal, it writes nothing.
2. **Text in, no fetching.** The report is text you pasted or a file you named. Nothing in it is followed, downloaded or run.
3. **No model.** The four stations are deterministic code. The same report, the same machine and the same moment give the same result, and every line can be checked against the article and the code.
4. **What could not be read is said to be unread.** A reading that could not be taken is never treated as "nothing there", let alone as "low risk".
5. **Drafted, never switched on.** The detections are drafts that wait for you.
6. **Counts only.** The door's record holds no text sent by a caller.
7. **The list of actions does not change.** The door's findings land on modules and actions that already exist. The fifteen signed actions did not become sixteen.
8. **The rules are in the open.** The reference line of the ratings, the score and the rule for the verdict are written at the top of the code and at the end of the report.
9. **The limits are stated.** Every recon report says: no port was connected to, whether it can be broken into cannot be confirmed, and finding nothing does not mean safe.

## 7. Architecture

```mermaid
flowchart TB
  subgraph entry["How a report comes in"]
    page["Console page 「防护剧本」: paste the text"]
    cli["Terminal: npm run playbook"]
    api["Local interface: POST /api/playbook"]
  end
  chat["Chat: knows the playbooks by name, takes no report"]
  entry --> run["runPlaybook: one station after another, in the playbook's order"]
  chat -- "list the attack paths, look into a finding (no report)" --> run
  run --> s5["One more station: investigation, investigate.ts: reads Athena's own audit ledger only"]
  run --> s1["① Threat intelligence, threat-intel.ts: reads this text only"]
  s1 -- "techniques, indicators, actors" --> s2["② Recon, recon.ts: reads this computer's configuration only"]
  s2 -- "present or not, candidates, paths" --> s3["③ Detection, detect.ts: compare, draft, replay over local logs"]
  s3 -- "coverage, drafts, ratings" --> s4["④ Ranking, posture.ts: impact × likelihood, more when the report uses it"]
  s2 -. reads .-> host["The system's own port list, file names in web roots, the process table, file permissions, the items of the basics check"]
  s3 -. reads .-> logs["System sign-in log, web access log, the watch's findings in the audit ledger"]
  run --> ledger[("Ledger: PlaybookSession, PlaybookStep, one AuditEvent row, one pending GovernanceProposal")]
  subgraph door["scripts/serve.cjs: the one door every request uses"]
    guard["Loopback Host guard → cross-site refusal"] --> count["Counting at the door, door-watch.cjs"]
    count -- "decoy address" --> slow["A worthless fake page, slowly"]
    count -- "default user agent of the attack framework" --> deny["403"]
    count -- "everything else" --> limit["Request limits → the Next.js application"]
  end
  count --> record["State folder, door-watch.json: totals per day, the times of the four signs"]
  record --> beat["The once-a-minute watch: a sign not yet said is a finding, one kind once an hour"]
  beat --> cut["Existing actions (demo ledger): raise honeytoken density / isolate the inbound channel; one audit row; outbound model calls paused only when the fake credential was used"]
  record -. "totals of the last fourteen days" .-> s3
```

The two paths do not depend on each other: a playbook is something you ask for, and the door is something the server does all the time. All they share is the ledger and the state folder.

## 8. Models

What was added **uses no large language model**. This is the opposite of Microsoft Perception, and deliberate:

- A threat report is text somebody else wrote, and it can carry words meant for a model. Handing it to a model that can call tools opens one more path for injection. Deterministic code knows only the forms it knows and treats everything else as plain text.
- Athena's rule is that a model may decide what is said, never what is done. Reading a computer's configuration and ranking its risks should come out the same every time, with a source for every line.
- The price is plain: reading a report by words and sentence patterns is less supple than a large model. It will miss things and read too much, and the end of every report says so.

| Use | Which model | What the model can decide |
| --- | --- | --- |
| Chat answers | The five-seat model stack: Qwen3 on local Ollama, or a hosted seat you gave a key for | Only what is said; the answer passes two checks |
| Proposing a reading for a statement the rules did not recognise | The local Ollama seat only | Only a choice among fixed categories, and it takes your 「确认」 (confirm) |
| The hunt and the verification of the security audit | The local Ollama seat only | Only "to be verified" or "rejected" |
| Injection verdict | A local text classifier | Only "normal" or "injection" |
| **The stations of the playbooks, and the door** | **No model** | — |

The text of a report never enters a model's prompt: it does not go through the chat, and the stations call no model.

## 9. Code

| File | Lines | What it does |
| --- | --- | --- |
| `src/lib/os/playbook/index.ts` | 283 | The six playbooks; `runPlaybook` runs the stations in order, writes the session and the pending proposal; the at-a-glance text |
| `src/lib/os/playbook/attack.ts` | 158 | 66 ATT&CK techniques: id, name and tactics (from MITRE's data), the "thing on the defender's side" each maps to, and the cue that finds it in a description |
| `src/lib/os/playbook/threat-intel.ts` | 419 | Station one: reads the report for actors, tools, indicators, techniques and behaviours, ranks the recommendations; values from the report are written so they cannot be clicked |
| `src/lib/os/playbook/recon.ts` | 352 | Station two: reads a few facts of this machine (file names, permissions, the process table); the comparison, the candidates, the paths under takeover, the limits of the reading |
| `src/lib/os/playbook/detect.ts` | 818 | Station three: the nine things already watched, the nine drafts and their Sigma rules, parsing of the sign-in and access logs, the replay, the ratings |
| `src/lib/os/playbook/posture.ts` | 179 | Station four: score, order, verdict, the list of what could not be read |
| `src/lib/os/playbook/investigate.ts` | 174 | One more station: puts a finding of the watch back into its context; how a row of the ledger is read, the three assessments, what to check first for each kind |
| `src/lib/os/playbook/door.ts` | 125 | Reads the door's record into findings for the watch; which existing module each sign lands on |
| `scripts/door-watch.cjs` | 426 | The door: the table of decoy addresses, the fake pages, the classes of user agent, the test for a burst, the per-day record, the bounded writes. Plain functions; the clock is passed in |
| `scripts/serve.cjs` | changed | Puts the door after the cross-site refusal and before the request limits; `ATHENA_DECOYS`; writes the record on the way out |
| `scripts/playbook.ts` | 185 | `npm run playbook` |
| `scripts/self-check-playbook.ts` | 664 | The self-check of all this, 176 assertion sites (some sit in loops and count once per item) |
| `scripts/self-check.ts` | changed | Calls the one above |
| `src/app/api/playbook/route.ts` | 70 | The local interface: list, one session, start one; the body is counted as it is read, and reading stops at the limit |
| `src/app/(console)/playbooks/page.tsx` | 136 | The console page: the form, four columns at a glance, four reports, the sessions so far |
| `src/app/(console)/layout.tsx` | changed | 「防护剧本」 added to the left column |
| `src/app/api/bot/route.ts` | changed | The watch branch reads the door's signs; the `playbook` intent of the chat |
| `src/lib/os/dot-mind.ts` | changed | The `playbook` intent: only a line that is the name of a playbook and nothing else |
| `src/lib/os/basics/notices.ts` | changed | The "door" kind of waiting notice: its subject can only be one of four fixed words |
| `src/lib/os/local-breaker.ts` | changed | One more kind of finding, "door" |
| `src/lib/os/memory-note.ts` | 24 | A sentence for the owner when the memory reaches six tenths of its limit: in development mode, why and what to do |
| `package.json` | changed | `npm run playbook`, and `npm run serve` for everyday use |
| `prisma/schema.prisma` | changed | Two new tables and one migration |

## 10. Database and ER diagram

SQLite, one file. This work takes it from ten tables to twelve. The two new ones:

- **PlaybookSession**: one row per session. The full text of the report is not stored, only its sha256, its length and its first 300 characters (written so they cannot be clicked).
- **PlaybookStep**: one row per station of a session. `output` is the station's structured output (JSON) and `report` is the Markdown for a person to read.

```mermaid
erDiagram
  PlaybookSession ||--o{ PlaybookStep : "sessionId, deleted with the session"
  PlaybookSession }o..|| AuditEvent : "one playbook_run row per session, no foreign key"
  PlaybookSession }o..o| GovernanceProposal : "one detection-drafts row when detections were drafted, no foreign key"

  PlaybookSession {
    string id PK
    datetime startedAt
    datetime finishedAt "nullable"
    string playbook "one of the five playbook names"
    string title "the name of the report"
    string inputSha "sha256 of the whole report"
    int inputChars
    string excerpt "first 300 characters, made inert"
    string status "in_progress, completed, ended_with_failures"
    string verdict "nullable: significantly exposed, exposed, nothing found, could not be read"
    string glance "JSON: a few lines per station"
  }
  PlaybookStep {
    string id PK
    string sessionId FK
    int ordinal "which station in order"
    string station "one of the four station names"
    string status "in_progress, completed, failed"
    datetime startedAt "nullable"
    datetime finishedAt "nullable"
    string output "JSON: the station's structured output"
    string report "Markdown"
  }
  AuditEvent {
    string id PK
    datetime at
    string actor
    string moduleSlug
    string action "new: playbook_run"
    string detail
  }
  GovernanceProposal {
    string id PK
    string kind "new: detection-drafts"
    string title
    string status
    boolean merged
  }
```

The full fields of the other ten tables are in [CODE-AND-DATA.en.md](CODE-AND-DATA.en.md).

Besides the ledger, the state folder (`~/.local/state/athena/` on Linux, `%LOCALAPPDATA%\athena\` on Windows) has one more file:

| File | Contents |
| --- | --- |
| `door-watch.json` | The fake credential of this installation; totals for each of the last fourteen days (minutes with a request, requests, decoy requests, the counts of three classes of user agent, bursts); for each of the four signs its count, the last time it was seen, and whether the door answered then or only counted. Readable and writable by this account only |

## 11. Directory tree

Only the parts this work touches; `+` marks what is new and `~` what was changed.

```text
Athena/
├── .env.example                      ~ ATHENA_DECOYS added
├── package.json                      ~ npm run playbook and npm run serve added
├── docs/
│   └── THREAT-PLAYBOOKS.{zh,en,ja}.md   + this page
├── prisma/
│   ├── schema.prisma                 ~ PlaybookSession, PlaybookStep
│   └── migrations/20261201100000_playbooks/migration.sql   +
├── scripts/
│   ├── serve.cjs                     ~ the door, between the cross-site refusal and the limits
│   ├── door-watch.cjs                + decoys, slow answers, the fake credential, the per-day record
│   ├── playbook.ts                   + npm run playbook
│   ├── self-check.ts                 ~ calls the one below
│   └── self-check-playbook.ts        + 176 assertion sites
└── src/
    ├── app/
    │   ├── (console)/
    │   │   ├── layout.tsx            ~ 「防护剧本」 in the left column
    │   │   └── playbooks/page.tsx    + start, at a glance, reports, sessions
    │   └── api/
    │       ├── bot/route.ts          ~ the watch reads the door's signs; the playbook intent
    │       └── playbook/route.ts     + the local interface
    └── lib/os/
        ├── playbook/                 + eight files, see section 9
        ├── basics/notices.ts         ~ the "door" kind of waiting notice
        ├── dot-mind.ts               ~ the playbook intent
        ├── memory-note.ts            + a sentence for the owner when memory runs low
        └── local-breaker.ts          ~ one more kind of finding, "door"
```

## 12. Tests

**The self-check** (`npm run check`) gained 176 assertion sites (some sit in loops and count once per item). It uses no network and no model and does not depend on the machine it runs on: the reports are two short texts written for the check, host readings are passed in, and the ledger is a temporary copy of the real one. It has ten parts: the technique table, reading a report, recon, detection, ranking, playbooks and sessions, the door, the chat knowing only the names of the playbooks, looking into the watch's findings, and saying so when memory runs low.

**Live tests** were made in an isolated temporary copy: a production build listening on 127.0.0.1 only, with its own ledger, state folder and port. The real ledger was not touched, and no request was sent to any address but Athena's own. The table below was made on 2026-12-02 on the final code, from the command line. Readings about the development machine itself (which ports it has open, how far it is patched) are not printed here.

| What was tested | Result |
| --- | --- |
| The full text of article B (58,483 characters) given through the interface to "protect against one threat report" | 200 in 2.6 seconds, all four stations done. Station one read 42 techniques: all 30 ids Microsoft lists itself, and 12 more read out of descriptions; 6 actors, 22 tools, 2 user agents, 5 behaviours. 9 detections drafted, one pending proposal left |
| The same article once more | One more session, no second proposal |
| Refusals of the interface | An address in place of the text 400; a playbook that does not exist 400; two million characters 413; not JSON 400; sent from another site 403; a session id that does not exist 404 |
| The page `/playbooks`, and its "start" form submitted without scripts | The page 200, with the headings of all four stations; the form answers 303 and leads to the page of that session; too short a text leads back to the hint |
| Chat: 「防护剧本」, 「盘点攻击路径」, 「攻击路径」, 「调查发现」, 「攻击路径是什么」 | In order: the explanation with the last session; "list the attack paths" is run; the explanation only (no verb, so this machine is not read); the investigation is run (no findings yet, and it says so); handed to the ordinary chat |
| Six decoy addresses: `/.env`, `/.git/config`, `/wp-login.php`, `/admin`, `/api/v1/users`, `/server-status` | All 200, after 2.3 to 5.7 seconds; no name of Athena in the headers or the body of the answers, and no header of the front guard |
| Four real addresses: `/`, `/api/status`, `/playbooks`, `/basics` | All 200, within 0.03 seconds |
| User agents `artex-enrich/1.0`, `norma/0.4`, `curl/8.5.0` | 403, 200, 200 |
| 12 decoy requests at once | 8 answered slowly (2.6 to 5.3 seconds), 4 answered 404 at once |
| 120 different addresses that do not exist | 120 times 404, and one "paths tried in bulk" noted |
| The fake credential brought back in the address | The request is 200 as usual, and "fake credential used" is noted |
| The door's record after all this | 354 bytes, mode 600, with none of the paths or user agents that were sent |
| No page open, waiting for the watch | Within 50 seconds four `local_breaker` rows in the ledger, each naming its sign: three on "raise honeytoken density", the fake credential on "isolate the inbound channel". A page poll receives four sentences, and only the one about the fake credential says outbound model calls are paused. A minute later there are still four rows |
| 70 writes to a decoy address, then 61 writes to a page path | The first: 8 times 200 and 62 times 404. The second: the first 60 pass and the 61st is 429, so the decoy requests spent none of the controls' allowance. Engaging the kill switch meanwhile is still 200 |
| Saying 「调查发现」 once there are findings | The weightiest one is taken (fake credential used); 4 findings of 4 kinds within a day of it; the assessment is "several together", with the statement that the ledger cannot tell whether it is an intrusion |
| Restart with `ATHENA_DECOYS=0`, once set in the shell and once written in `.env` | The same both times: `/.env` is 404 at once, with the front guard's header; that user agent gets 200; the record goes on counting and notes "not answered". Both sentences of the watch say "only counted" |
| A playbook run without writing to the ledger, with the state folder and the listed folder listed before and after | Not one file more |

**Review** was done in two rounds. The first was the writer rereading the code; for the second, two reviewers who could not see the writer's conclusions were asked, one for the door and one for the stations. The one for the stations did not hand in a report, because its sign-in session expired; the experiment scripts and outputs it left were rerun and checked one by one by the writer before they were used. The two rounds and the live tests led to these changes, listed so that they are not made again:

- The replay of the sign-in log became extremely slow when one source had tens of thousands of failures, which is exactly the log a real password spray writes. It now makes one pass.
- Several patterns that read the report and the logs took twenty seconds or more on text written to slow them down (a long run of digits, a keyword repeated dozens of times in a line, a request with no closing quote). None of them goes back and forth over the same stretch any more, and timed assertions were added.
- The door wrote to disk on every decoy request, and its record could grow beyond a megabyte. It is now kept per day and written at most once in five seconds.
- One kind of sign used to be said once in twelve hours, and never if nobody read it within ten minutes. It now counts per hour and is said however late it is read.
- `ATHENA_DECOYS=0` written in `.env` had no effect (the switch was read too early), while the sentences said it was off.
- The fake credential coming back landed on the wrong action, and was not recognised inside a Basic header, in upper case or posted through a form.
- An edited record of the door could push the real days out and schedule a made-up finding; a pipe at the record's path could hang the server.
- Readings that could not be taken were called "none" in several places: the process table not read, a web root that could not be listed, the basics check not read.
- A playbook without a report ranked five risks and concluded "no exposure found" in the same breath.
- A playbook planted canary files when it called the basics check, which did not fit "every station only reads".
- Control characters, an upper-case `HTTP://` and image and link syntax from a report could reach the report and the name of the session as they were.
- Misreadings of a report: `enrollment` read as a large language model, `corridor` as broken access control, "Heavy Rain" as an actor; an address at the end of a sentence and a shortened IPv6 address not read.
- The live tests also ran into an older problem of the ordinary chat: when a model seat gave no answer in 40 seconds, the request ended as an empty 500. It now says plainly that no seat answered.
- The last one was found only after delivery. A server left running in development mode (`npm run dev`) ran out of memory after five and a half days and stopped, and the watch with it. Measured: in development mode every reading of the watch leaves about 0.4 MB behind and every page opened about 1 MB, none of it given back; under the same requests in production mode the memory was 69 MB before and 70 MB after 600 readings. Neither the playbooks nor the door cause it: any request does the same in development mode. The command for everyday use is now `npm run serve` (a build, then production mode); a server started in development mode says so in the terminal; and when the memory reaches six tenths of its limit, the chat says so.

Tests that were not made: the page was not clicked through in a browser (page and form were fetched and submitted from the command line); nothing was run on Windows; nothing was tested with real intrusion traffic, and every request in the door tests was sent by the tester.

## 13. Deployment

As before; see [GETTING-STARTED.en.md](GETTING-STARTED.en.md). On an existing installation, pull the new code and run `npm run setup` once more: it applies the new migration (two tables) to the ledger and leaves the existing data alone. Then start it with `npm run serve` (not `npm run dev` if it is to be left running; see section 14). Back up the ledger before you start: `npm run basics -- backup`.

There is no new dependency and no new required setting. `ATHENA_DECOYS` is on when it is not set.

## 14. Known limits

- **This is not Microsoft Perception, and not a copy of it.** What is aligned is the flow and the limits in the public documentation. Its code, prompts, models and orchestration cannot be seen from outside (see section 3).
- **A report is read by words and sentence patterns.** A technique with no id and a wording outside the cues is missed, and a vague sentence can be read as a technique. That is why every "read out of a description" entry carries the original words. In a report in Japanese or another language, only stated ids, indicators and a few wordings are recognised.
- **The technique table has only 66 entries.** They are the ones reports on automated intrusions tend to name, plus the ones a single computer can say something about. An id outside the table is listed and not interpreted.
- **Recon sees only this one computer.** Athena reads no cloud tenant, no Windows domain, no router and no firewall; a technique of the report that lands there is marked "not on this computer". Inside WSL it reads the Linux side.
- **"Open beyond this machine" describes where a listener listens.** Whether a firewall or a router blocks it, Athena does not read.
- **On Windows the account behind a listener cannot be read.** The path is worked out for the worst case there, and the report says so.
- **The replay understands only a few logs.** The lines sshd writes to the system sign-in log on Linux, and web access logs in the common format. Athena does not read logs of process starts, file writes or outbound connections, and the drafts that need them are marked "log missing" or "not rated". There is no replay on Windows yet.
- **"Estimated ready" is an estimate.** The reference line is this computer's own count of watch findings over fourteen days; with little log and an idle machine, "never fired" comes easily.
- **The Sigma rules are drafts.** Field names follow Sigma's generic usage; in your own log system, match the fields first, then tune.
- **The rules for the score and the verdict are Athena's own.** They can be checked, but they have not been calibrated on many environments.
- **The door guards Athena's own port only.** It is not a honeypot for your other services. Athena listens on loopback only, so whoever knocks is a program on this computer or a web page open in your browser.
- **The fake credential is looked for in headers, in the address and in decoy forms only.** The body of a request to a real route is not looked at: the application reads that, and the door leaves it alone.
- **Only one framework's default user agent is known.** Once the default is changed it is not recognised, as article B says itself. It is a supporting sign, not a line of defence.
- **One kind of sign is said once an hour.** The counts in that time are in the record, not in the chat.
- **A web page in your browser can knock on this door too.** A page can make your browser ask for a decoy address or try paths in bulk; Athena says it once and records a row. The page cannot read the fake page, so it cannot get the fake credential, and so it cannot set off the one sign that pauses the model calls.
- **The investigation sees only Athena's own ledger.** It holds a time, a kind and a count. What a task is called, which account it was and where a source came from are for you to look up in the system; what happened while the watch was not running is not in it.
- **Development mode is not for leaving running.** `npm run dev` is for changing the code: it keeps debugging records for every request, its memory only grows, and after some days it stops by itself and the watch with it. For everyday use, `npm run serve`.
- **What was not built.** The three identity playbooks, MCP, automation rules and schedules, and questions put to a session. Alert triage and attack investigation go only as far as Athena's own findings.

## 15. Sources

Microsoft's two articles:
[Article A: Defending against ARTEX with Microsoft Perception (2026-11-29)](https://www.microsoft.com/en-us/security/blog/2026/11/29/defending-against-artex-with-microsoft-perception/) ·
[Article B: What defenders need to know about ARTEX (2026-11-25)](https://www.microsoft.com/en-us/security/blog/2026/11/25/what-defenders-need-to-know-artex-agentic-ai-framework-threat-actors-abuse/)

The public documentation of Microsoft Perception:
[Microsoft Learn: the agentic-security section](https://learn.microsoft.com/en-us/security/agentic-security/) ·
[Overview](https://learn.microsoft.com/en-us/security/agentic-security/agentic-security-overview) ·
[Playbooks](https://learn.microsoft.com/en-us/security/agentic-security/agentic-security-playbooks) ·
[Sessions](https://learn.microsoft.com/en-us/security/agentic-security/agentic-security-sessions) ·
[Threat Intelligence Agent](https://learn.microsoft.com/en-us/security/agentic-security/threat-intelligence-agent) ·
[Recon Agent](https://learn.microsoft.com/en-us/security/agentic-security/recon-agent) ·
[Detection Authoring Agent](https://learn.microsoft.com/en-us/security/agentic-security/detection-authoring-agent) ·
[Posture Prioritization Agent](https://learn.microsoft.com/en-us/security/agentic-security/posture-prioritization-agent) ·
[The Tech Community post](https://techcommunity.microsoft.com/blog/azureinfrastructureblog/microsoft-perception-for-azure-platform-teams-how-multi-agent-security-works/4574740)

The technique table and the rule format:
[MITRE ATT&CK](https://attack.mitre.org/) (Enterprise 20.1; ids, names and tactics reproduced under its terms of use: © 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.) ·
[The Sigma rule format](https://github.com/SigmaHQ/sigma-specification)

Tools used for the research:
[REA](https://github.com/morluto/rea) ([site](https://rea.tools/)) ·
[craft-anything](https://github.com/storytold/craft-anything)

Microsoft, Microsoft Defender, Microsoft Entra, Azure and Microsoft Perception are trademarks of Microsoft, used here only to refer to the things themselves. Everything Athena draws on, and its open-source resources, are in [SOURCES.en.md](SOURCES.en.md).
