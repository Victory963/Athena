# Athena's code and database (2026-11-14)

[中文](CODE-AND-DATA.zh.md) · English · [日本語](CODE-AND-DATA.ja.md)

This page is for people who want to read or change the code: what technology is used, how the files are laid out, what each file is responsible for, which functions a request passes through, what is in the database, and which APIs and settings there are. For how Athena works, see [HANDBOOK.en.md](HANDBOOK.en.md).

## 1. Technology stack

| Part | What is used | What it does |
| --- | --- | --- |
| Interface and server | Next.js 15 (App Router), React 19, TypeScript | One process serves both the pages and the APIs |
| Database | Prisma 6 + SQLite | A single local file, `prisma/dev.db`; no database server |
| Desktop shell | Electron 44 | Optional. Puts the chat interface in a window |
| Styles | The chat interface uses CSS inlined in `dot-css.ts`; the console uses Tailwind 3 | — |
| Injection classifier | `@huggingface/transformers` plus `onnxruntime-node` | Runs a text classification model on the CPU |
| Scripts | `tsx` | Runs the self-check and the evaluation, written in TypeScript, directly |
| Large models | Local Ollama, or a hosted API you have entered a key for | Optional. Athena runs without them |

The code is about 11,000 lines (docs not included), of which about 10,100 are TypeScript; the evaluation sentences are counted in this too.

## 2. Directory tree

```text
Athena/
├── README.md
├── package.json                  scripts and dependencies
├── package-lock.json             locked dependency versions
├── .env.example                  sample configuration; copy it to .env
├── next.config.ts                Next.js configuration
├── tsconfig.json                 TypeScript configuration; @/ points to src/
├── tailwind.config.ts            Tailwind configuration for the console
├── postcss.config.js
├── docs/                         docs in Chinese, English and Japanese
├── vendor/security-audit-skill/   Cloudflare's security-audit skill, unmodified, with a sha256 manifest
├── electron/
│   ├── main.cjs                  desktop window: confirms that Athena is on the port, then opens the window
│   ├── preload.cjs               exposes only three methods: hide, list screens, choose a screen
│   └── launch-config.cjs         the single source of the listen address and port (command line first, then .env)
├── prisma/
│   ├── schema.prisma             definitions of the twelve tables
│   ├── seed.ts                   loads the demo data
│   └── migrations/               SQL that creates the tables
├── scripts/
│   ├── setup.cjs                 npm run setup: creates .env, creates the database, loads the demo data
│   ├── serve.cjs                 npm run dev / start: starts Next behind the loopback Host guard
│   ├── self-check.ts             npm run check: self-check
│   ├── self-check-audit.ts       the security-audit part of the self-check
│   ├── security-audit.ts         npm run audit:security: security audit of this repository
│   ├── basics.ts                 npm run basics: the basics check, ledger backup, canary files
│   ├── rate-limit.cjs            request limits used by the front server
│   ├── door-watch.cjs            the front server's door: decoy addresses, slow answers, the fake credential, the per-day record
│   ├── self-check-basics.ts      the basics-check part of the self-check
│   ├── playbook.ts               npm run playbook: the playbooks
│   ├── self-check-playbook.ts    the playbooks-and-door part of the self-check
│   ├── basics-eval.ts            npm run eval:basics: the routing check for the basics check and for reports
│   ├── basics-eval-set.ts        the held-out sets, written blind and frozen, four of them
│   ├── defense-eval.ts           npm run eval: defensive evaluation
│   ├── defense-eval-set.ts       the lines used by the evaluation
│   ├── warm-guard.ts             forces one calibration of the injection classifier, run by hand
│   └── install-glm-5.2.py        downloads the GLM-5.2 weights by hand (about 217 GB; Athena never runs it itself)
└── src/
    ├── middleware.ts             every request passes here first: the request guard
    ├── app/
    │   ├── page.tsx              home page: the chat interface
    │   ├── layout.tsx            site-wide shell
    │   ├── globals.css
    │   ├── actions.ts            the server action behind the console buttons
    │   ├── (console)/            console pages
    │   │   ├── layout.tsx        left column, top bar, kill switch button
    │   │   ├── os/               control plane
    │   │   ├── modules/[slug]/   a single module
    │   │   ├── audit/            audit ledger
    │   │   ├── security-audit/   security-audit runs (read-only)
    │   │   ├── basics/           basics-check results (read-only)
    │   │   ├── playbooks/        the playbooks: start, four columns at a glance, reports, sessions so far
    │   │   ├── overview/  architecture/  swot/  roadmap/
    │   ├── lp/[lang]/            introduction pages in three languages
    │   └── api/
    │       ├── bot/route.ts      the chat entry point; the most important file
    │       ├── status/           read-only: system status
    │       ├── audit/export/     read-only: audit export
    │       ├── kill/             presses or releases the kill switch
    │       ├── kill/on/          can only engage the kill switch; never limited
    │       ├── playbook/         the playbooks: list, one session, start one
    │       ├── governance/       approves or rejects governance proposals
    │       ├── modules/[slug]/run/  runs one module
    │       ├── signals/          only classifies one demo shape
    │       └── tick/             advances one tick
    ├── components/
    │   ├── bot/
    │   │   ├── AthenaDot.tsx     all the interaction of the chat interface
    │   │   ├── dot-css.ts        styles of the chat interface
    │   │   └── frame-look.ts     rough on-device check of the screen image
    │   ├── Pipeline.tsx          the five-step pipeline on a module page
    │   ├── DomainPanel.tsx       the demo domain state on a module page
    │   ├── SignalLab.tsx         the three shape buttons on the architecture page
    │   └── Ticker.tsx            the continuous tick button
    └── lib/
        ├── prisma.ts             Prisma client singleton
        ├── seed.ts               makes sure the demo data is loaded when a request comes in
        ├── lp.ts                 trilingual copy for the introduction pages
        └── os/                   defensive logic; see the next section
```

Local files that do not go into the repository: `.env`, `prisma/dev.db`, `.cache/`, `node_modules/`, `.next/`.

## 3. Code map: `src/lib/os/`

All the defensive logic is in this directory.

| File | Lines | Responsibility | Main exports |
| --- | --- | --- | --- |
| `constitution.ts` | 306 | The constitution: the fifteen actions, twenty forbidden items, action effects, fitness, policy shapes, the six layers of law | `CLOSED_ACTUATORS`, `FORBIDDEN`, `EFFECTS`, `fitnessOf`, `inferPolicy`, `reviewCall`, `planMtd` |
| `catalog.ts` | 505 | Definitions of the twenty-two modules and the seven demo tenants | `MODULES`, `TENANTS`, `moduleBySlug` |
| `engine.ts` | 751 | The execution engine: observe, infer, propose, evaluate, promote or gate, roll back, tick, kill switch, governance | `executeLoop`, `tickSim`, `decide`, `evaluateDecision`, `rollbackModule`, `resolveGate`, `setKill`, `decideGovernance` |
| `dot-mind.ts` | 801 | Which intent a line belongs to; the refusal gate; all the fixed replies | `parseIntent`, `isOffenseRequest`, `asksToSeeHost`, `speak…` |
| `triage.ts` | 777 | Telemetry triage: the two-cue rules, the question check, the routine check, validation of the model's readings | `matchSymptom`, `isQuestionOnly`, `readsAsRoutine`, `worthAsking`, `readSuggestion`, `sharedRun`, `TRIAGE_SYSTEM` |
| `adversary-artex.ts` | 208 | The ARTEX adversary profile: read-only fingerprints and the matching moves | `readArtexMove`, `isArtexQuery`, `speakArtexProfile` |
| `upgrade.ts` | 142 | Turns a line into a move; software root of trust; patch gate; synthetic self-play | `readOpponentMove`, `attest`, `selfPlay`, `upgradeBoard` |
| `model-stack.ts` | 343 | The five-seat model stack: who is on duty, which seat to choose, how to ask | `stackBoard`, `askDefender`, `askLocalSeat`, `askLocalSeatDetailed`, `chooseLightModel`, `pickLane`, `isUncensored`, `isOffenseTool` |
| `glm-resident.ts` | 233 | The Zhipu GLM channel; identity check of the local GLM server; register of the GLM-5.2 weights | `askGlm`, `glmStatus`, `localGlmReady` |
| `prompt-rules.ts` | 197 | The two kinds of question in the chat prompt, and the rules that must always be kept; validation of the whole reply and of each sentence | `CHAT_KINDS`, `SEAT_RULES`, `vetReply`, `groundReply`, `unsupportedClaim` |
| `local-breaker.ts` | 767 | The local breaker: readings on Windows and Linux, decision, baseline, firewall rule | `readLocalBreaker`, `decideBreaker`, `noteBaseline`, `holdOutbound`, `blockPublicSource`, `parseAuthLines` |
| `host-sense.ts` | 205 | Host sensing: process count, listening ports, memory, disk | `senseHost`, `hostPolicyHint`, `parseSsListeners` |
| `guard-roster.ts` | 130 | The closed roster of injection guards, the local lexicon, the frozen holdout, the on-duty record | `lexiconLabel`, `GUARD_HOLDOUT`, `admitRepo`, `readPin` |
| `guard-rank.ts` | 191 | Loads classifiers, ranks them on the holdout, turns new classifiers on the Hub into proposals | `activeGuardLabel`, `rankGuards` |
| `request-guard.ts` | 70 | The guard decision for Athena's own APIs; a pure function | `guardRequest` |
| `owner-audit.ts` | 73 | Read-only audit of this repository with Semgrep | `auditOwnerRepo` |
| `security-audit/skill.ts` | 146 | Checks the vendored security-audit skill; extracts its text blocks; runs its two validators | `verifySkill`, `blockText`, `runValidator` |
| `security-audit/recon.ts` | 260 | Read-only reconnaissance for the security audit: entry points, dangerous sinks, the commit | `reconRepo`, `scanSource`, `architectureSummary` |
| `security-audit/ledger.ts` | 228 | The coverage ledger: units, ID encoding, priority, deferral | `seedUnits`, `coverageId`, `huntingOrder`, `defer` |
| `security-audit/hunt.ts` | 458 | Hunting with the local model, the re-check of "covered", independent verification, quote checks | `huntUnit`, `groundRecord`, `readHunterResult`, `readCoverCheck` |
| `security-audit/run.ts` | 451 | Run folders, the two structured files, reports, import | `createRun`, `finalizeRun`, `importRun`, `latestRun` |
| `security-audit/index.ts` | 358 | Starting and closing a run, closing interrupted runs, carrying results onto the ledger, replies | `beginAudit`, `closeStale`, `applyRun`, `speakAuditStatus` |
| `basics/index.ts` | 377 | The basics check: assembles ten items, orders "do these first", writes the ledger, builds the reply | `runBasics`, `speakBasics`, `latestStored`, `parseFront` |
| `basics/exposure.ts` | 374 | This computer's own listening ports: reading, classifying, ranking by "impact × reach" | `readExposure`, `rankExposure`, `parseSsProcesses`, `parseWindowsListeners` |
| `basics/patch.ts` | 295 | Patch reading and grade; remembers since when updates have waited | `readPatch`, `gradePatch`, `notePending` |
| `basics/backup.ts` | 395 | Ledger snapshot, sha256 manifest, optional encryption, restore drill, backup posture | `createBackup`, `verifyBackup`, `backupPosture` |
| `basics/canary.ts` | 488 | Canary files and their record: planting, checking, resetting, the trip decision file by file | `plantCanaries`, `checkCanaries`, `canaryDecision` |
| `basics/credentials.ts` | 469 | Credential checks on `.env`, the build output and the source; names and locations only | `readCredentials`, `scanSourceSecrets`, `findBundleLeaks` |
| `basics/coverage.ts` | 112 | The hourly watch record | `noteBeat`, `readCoverage` |
| `basics/retention.ts` | 80 | Retention reading; the explicit clean-up | `readRetention`, `pruneExpired` |
| `basics/metrics.ts` | 73 | The three quality numbers | `readMetrics`, `speakMetrics` |
| `basics/remote-login.ts` | 349 | SSH and Remote Desktop settings | `readRemoteLogin`, `parseSshd` |
| `basics/notices.ts` | 251 | What the watch found: facts only, the sentence is built by the code, a name is spoken only when the settings or the ledger know it | `queueNotice`, `takeNotices`, `speakNotice` |
| `basics/atomic.ts` | 21 | Atomic writes of state files: write a temporary file, then rename it | `writeAtomic` |
| `playbook/index.ts` | 283 | The playbooks: the six definitions, running the stations in order, writing the session and the pending proposal | `PLAYBOOKS`, `runPlaybook`, `speakGlance`, `listSessions`, `loadSession` |
| `playbook/attack.ts` | 158 | 66 ATT&CK techniques (ids, names and tactics from MITRE's data), the "thing on the defender's side" each maps to, and the cue that finds it | `TECHNIQUES`, `techniqueById`, `SURFACE_LABEL` |
| `playbook/threat-intel.ts` | 419 | Station one: reads actors, tools, indicators and techniques out of a text; values from the report are written so they cannot be clicked | `extractThreatIntel`, `reportThreatIntel`, `refang` |
| `playbook/recon.ts` | 352 | Station two: from this computer's configuration alone, the comparison, the candidates and the paths under takeover | `readHostFacts`, `assessExposure`, `reportRecon` |
| `playbook/detect.ts` | 818 | Station three: what is already watched, the nine drafts and their Sigma rules, log parsing, replay, ratings | `authorDetections`, `readHistory`, `sprayThenSuccess`, `parseAuthEvents`, `parseAccessLog` |
| `playbook/posture.ts` | 179 | Station four: score, order, verdict, the list of what could not be read | `prioritise`, `scoreOf`, `verdictOf` |
| `playbook/investigate.ts` | 174 | One more station: puts a finding of the watch back into its context, reading Athena's own audit ledger only | `readFindings`, `parseFindingRow`, `investigate`, `reportInvestigation` |
| `playbook/door.ts` | 125 | Reads the door's record into findings for the watch, on modules that already exist | `readDoorSigns`, `decideDoor`, `doorAnswers` |
| `signals.ts` | 62 | Classification of the three demo shapes | `classifySignal` |
| `seed-all.ts` | 112 | Loads the demo data, only once | `seedAll` |
| `dot-ideas.ts` | 181 | The content of the two fixed replies 「第一性原理」 (first principles) and 「创意」 (ideas) | `PRINCIPLES`, `DOT_IDEAS` |
| `market.ts` | 134 | Vendor links cited by the SWOT and introduction pages | `VENDORS` |

Dependencies go one way: `constitution` depends on no other file; `catalog` depends only on it; `triage` and `adversary-artex` sit above that; `dot-mind` and `engine` sit higher still; `route.ts` wires them together.

## 4. Which functions a request passes through

**Reporting telemetry the rules recognise**:

```text
POST /api/bot
  middleware → guardRequest                       is it this computer's own page?
  route.POST → parseIntent                        dot-mind.ts
      isOffenseRequest                            refusal gate
      readOpponentMove                            upgrade.ts
          readArtexMove / matchSymptom            adversary-artex.ts / triage.ts
  engage(move)                                    route.ts
      releaseBusinessBudget                       steps back one notch when the business budget is full
      reviewCall(actuator)                        constitution.ts
      prisma.sensorReading.create                 records one own-side reading
      executeLoop                                 engine.ts
          inferPolicy → decide → evaluateDecision
          applyDomain → antibody / systemState / moduleState
  prisma.auditEvent.create                        records this line
```

**Reporting a statement the rules do not recognise**:

```text
route.POST → parseIntent returns talk
  activeGuardLabel                                injection check
  matchSymptom                                    a rule matches but it reads as routine → ask
  worthAsking → askLocalSeatDetailed(TRIAGE_SYSTEM)  asks only the local seat; waits up to 35 seconds
  readSuggestion                                  label is on the list; evidence is the line's own words
  pendingMove = …; speakSuggestion                waits for 「确认」 (confirm)
  no answer in time (model still loading) → speakSeatWaking  says so honestly; not treated as small talk
next line 「确认」 (confirm) → engage(pendingMove.move)
```

**Small talk**: `readingsDigest` → `askDefender` → `vetReply` → `groundReply` (removes made-up specific facts, sentence by sentence) → shown; or replaced by `groundedStatus` or `speakUnsupported`. When you ask 「你刚才做了什么」 (what did you just do), it goes through `recentActions` instead and reads the audit ledger directly.

**Breaker polling** (the page polls once every 20 seconds):

```text
POST /api/bot {watch: true}
  readLocalBreaker → noteBaseline → expireBreakerRules
  decideBreaker                                   picks one of four signals
  claimBreaker                                    the same event is not repeated within the quiet period
  rememberBreaker → holdOutbound(10 minutes) → blockPublicSource
  engage(…, without stepping the budget back)
```

**One tick**: `tickSim` → writes one synthetic reading → the module whose turn it is runs `executeLoop` → every fourth tick adds a governance proposal.

## 5. Database

SQLite: one file, twelve tables. They are defined in `prisma/schema.prisma`.

```mermaid
erDiagram
  Tenant ||--o{ ModuleState : "tenantId"
  Tenant ||--o{ SensorReading : "tenantId"
  ModuleState ||..o{ Antibody : "moduleSlug, no foreign key"
  ModuleState ||..o{ HoldoutCase : "moduleSlug, no foreign key"
  ModuleState ||..o{ AuditEvent : "moduleSlug, no foreign key"
  PlaybookSession ||--o{ PlaybookStep : "sessionId"

  SystemState {
    int id PK "always 1"
    boolean killSwitch
    float fitness
    float attackerCost
    float businessLoss
    float physicalRisk
    float businessBudget
    float physicalBudget
    float falsePositiveBudget
    int tick
    int catalogSize "always 15"
    datetime updatedAt
  }
  Tenant {
    string id PK
    string name
    string kind
    string narrative
  }
  ModuleState {
    string id PK "the module's slug"
    string name
    string domain
    string osRole "kernel or product"
    string tenantId FK
    string phase
    string status
    string gateReason
    string canAuto "JSON"
    string mustAsk "JSON"
    string observation "JSON"
    string inference "JSON"
    string proposal "JSON"
    string evaluation "JSON"
    string domainState "JSON"
    string previousDomain "JSON"
    datetime updatedAt
  }
  SensorReading {
    string id PK
    string tenantId FK
    string kind
    string summary
    string metrics "JSON"
    datetime createdAt
  }
  HoldoutCase {
    string id PK
    string moduleSlug
    string label
    string desired
    string behavior "JSON"
    boolean frozen
  }
  Antibody {
    string id PK
    string moduleSlug
    int version
    string actuator
    string params "JSON"
    float fitness
    boolean active
    datetime createdAt
  }
  AuditEvent {
    string id PK
    datetime at
    string actor
    string moduleSlug
    string action
    string detail
  }
  GovernanceProposal {
    string id PK
    string kind
    string title
    string detail
    string status
    boolean merged "always false"
    datetime createdAt
  }
  PostureCheck {
    string id PK
    datetime at
    string runId "shared by the ten rows of one check"
    string item "exposure, patch, backup and seven more"
    string status "ok, attention, action, unknown"
    int score
    string summary
    string detail "JSON: counts and names"
  }
  BackupRecord {
    string id PK
    datetime at
    string fileName
    string location "the backup folder"
    string deviceId
    boolean sameDevice "same disk as the ledger or not"
    int bytes
    string sha256
    int rows
    datetime verifiedAt "nullable"
    boolean verifyOk "nullable"
  }
  PlaybookSession {
    string id PK
    datetime startedAt
    datetime finishedAt "nullable"
    string playbook "one of the five playbook names"
    string title
    string inputSha "sha256 of the whole report"
    int inputChars
    string excerpt "first 300 characters, made inert"
    string status "in_progress, completed, ended_with_failures"
    string verdict "nullable"
    string glance "JSON: a few lines per station"
  }
  PlaybookStep {
    string id PK
    string sessionId FK
    int ordinal
    string station "one of the four station names"
    string status "in_progress, completed, failed"
    string output "JSON: the station's structured output"
    string report "Markdown"
  }
```

There are only three real foreign keys: `ModuleState.tenantId` and `SensorReading.tenantId` point to `Tenant`, and `PlaybookStep.sessionId` points to `PlaybookSession`. Antibodies, holdout cases and audit events are tied to a module through the `moduleSlug` string, which the database does not enforce. `SystemState` and `GovernanceProposal` are standalone tables.

| Table | What it stores | Initial rows | Who writes it |
| --- | --- | --- | --- |
| `SystemState` | Global state: the kill switch, the three components of fitness, the three budgets, the tick, the list length | 1 | The engine changes fitness on a promotion; a tick changes `tick`; `setKill` changes the kill switch |
| `Tenant` | The seven demo tenants | 7 | Written only when the demo data is loaded |
| `ModuleState` | The state of each of the twenty-two modules, the five-step record of its latest round, its demo domain state and the previous version of it | 22 | Written by the engine on every round; also by rollback and the human gate |
| `SensorReading` | Own-side readings. `metrics` holds nine numbers: interval variance, accounts per hour, leaked-field hits, repetition, gap minutes, vendor health, setpoint offset, tool calls per minute, number of scope expansions | 7 | One per tick; one for each cut made in chat |
| `HoldoutCase` | The frozen holdout, two cases per module | 44 | Written only when the demo data is loaded |
| `Antibody` | Promoted actions: a chain of versions per module, of which only one is active | 0 | Written by the engine on a promotion; deactivated on rollback |
| `AuditEvent` | The audit ledger | 1 | Written by every path |
| `GovernanceProposal` | Governance proposals. `merged` never becomes true | 2 | Written when the demo data is loaded, on a scope expansion, every four ticks, and when a new classifier is found; `status` changes when a person approves or rejects |
| `PostureCheck` | Results of the basics check, one row per item; the rows of one check share `runId`. `detail` holds counts and names only | 0 | Ten rows per check; `npm run basics -- prune --yes` deletes the expired ones |
| `BackupRecord` | A record per ledger snapshot: file name, sha256, row count, whether it sat on the ledger's disk, the result of the restore drill | 0 | Written by `npm run basics -- backup`; the drill sets `verifiedAt` and `verifyOk` |
| `PlaybookSession` | One session of a playbook: which playbook, the report's name and sha256 (the text is not stored), status, verdict, a few lines per station | 0 | One row per session; the status is set when it ends |
| `PlaybookStep` | One station of a session: its structured output (JSON) and the report for a person (Markdown) | 0 | Written when a station starts and updated when it ends; deleted with its session |

Common `action` values in the audit:

| `actor` | `action` | When |
| --- | --- | --- |
| `athena-dot` | `utterance` | You said a line that is neither small talk nor refused |
| `athena-dot` or `ticker` | `observe`, `infer` | The engine read the readings and inferred the policy shape |
| `engine` | `propose`, `eval`, `promote`, `gated`, `rejected`, `governance` | The engine's later steps |
| `athena-dot` | `suggest` | The local model proposed a reading |
| `human` | `confirm` | You confirmed a reading |
| `athena-dot` | `local_breaker` | The breaker hit |
| `athena-dot` | `host_sense`, `host_denied` | Athena looked at this computer, or was not allowed to |
| `athena-dot` | `rank` | Injection guard calibration |
| `athena-dot` | `basics_check`, `security_audit` | A basics check was run; a security-audit run finished |
| `human` | `retention_prune` | You deleted expired records in the terminal |
| `human` | `playbook_run` | A playbook was run |
| `human` | `kill_on`, `kill_off`, `gate_approve`, `gate_reject`, `gate_held`, `rollback`, `approved_by_human`, `rejected`, `seed` | Things a person did in the interface |
| `kill-switch` | `refused`, `tick_refused`, `rollback_refused`, `gate_refused` | Things the kill switch blocked |

## 6. HTTP APIs

All APIs are on the loopback address only, and every request passes the request guard first.

| Method and path | Request body | Returns | Side effects |
| --- | --- | --- | --- |
| `GET /api/bot` | — | The opening greeting, `state`, the injection guard on duty, GLM status | None |
| `POST /api/bot` | `{message, consent?, quiet?}` | `{text, mood, intent, state}`, possibly with `ideas` | Depends on the line; see section 5 of the handbook |
| `POST /api/bot` | `{watch: true}` | `{watch: {log, failed, tasks, starts, users, tasksOk, startsOk, usersOk, held}, stack: {headline, blocked}, text}` | Reads this computer; makes a cut when the breaker hits |
| `GET /api/status` | — | Kill switch, fitness, tick, list length, module states, proposals | None |
| `GET /api/audit/export` | — | Up to 500 audit rows, oldest first, with a statement saying 「这是演示账本」 (this is a demo ledger) | None |
| `POST /api/kill` | `{on: true or false}` | `{killSwitch, catalogSize}` | Presses or releases the kill switch |
| `POST /api/governance` | `{id, verdict}`; `verdict` is `approved_by_human`, and any other value counts as a rejection | `{status, merged, catalogSize}` | Changes the proposal's status; does not merge |
| `POST /api/modules/<slug>/run` | — | `{status, domainState, gateReason}` | Runs that module for one round |
| `POST /api/signals` | `{shape}`, one of `cadence`, `tool_burst`, `scope_creep` | Which policy and which action that shape would be assigned to | None; classification only |
| `POST /api/tick` | — | `{refused, tick, slug, status}` | Advances one tick |
| `GET /api/playbook` | — | The six playbooks and the latest sessions | None |
| `GET /api/playbook?id=<session id>` | — | One session: status, verdict, the at-a-glance lines, and the report of each station | None |
| `POST /api/playbook` | `{playbook, text, title?}`; `text` is the report itself, at most 400,000 characters; an address is not taken | `{id, status, verdict, glance, proposalMade}` | Reads this machine, read-only; writes one session; adds one pending proposal when detections were drafted |

The shape of `state`: `{killSwitch, fitness, tick, catalogSize, pending}`. `mood` is one of `idle`, `watching`, `thinking`, `gated`, `kill`.

## 7. Configuration

Everything goes in `.env`, and all of it may be left empty (except the database path).

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `file:./dev.db` | Location of the SQLite file, relative to `prisma/` |
| `ATHENA_PORT` | `3030` | Listening port, 1024 to 65535. It can go in `.env` or on the command line; the command line wins |
| `ATHENA_HOST` | `127.0.0.1` | Bind address. Changing it to anything else puts APIs that have no login onto the network. It can also go in `.env` |
| `ATHENA_ALLOWED_HOSTS` | empty | Extra `hostname:port` values the request guard accepts, comma-separated |
| `ZAI_API_KEY` (or `ZHIPU_API_KEY`, `GLM_API_KEY`) | empty | Connects Zhipu GLM-5.3 |
| `GLM_LOCAL_URL` | `http://127.0.0.1:8080` | A local GLM server; used only if it really lists a GLM model |
| `DEEPSEEK_API_KEY` | empty | Connects DeepSeek's official API |
| `DEEPSEEK_MODEL` | `deepseek-chat` | The model name used with the DeepSeek API |
| `HF_TOKEN` (or `HUGGING_FACE_HUB_TOKEN`) | empty | Sends the DeepSeek seat through the Hugging Face Router |
| `ATHENA_USER_DATA` | empty | The desktop shell's configuration directory. When it is set, this directory is used and is not mixed with the default one; this is for running a second copy of Athena on the same computer |
| `ATHENA_LIGHT_MODEL` | empty | When this computer has several Qwen3 models, chooses which one the light seat uses. Write the full name shown by `ollama list`; a name that is not in that list, does not contain qwen3, or is uncensored weights is never used |
| `ATHENA_BACKUP_DIR` | empty | Where ledger backups go. Point it at a folder on another disk |
| `ATHENA_BACKUP_PASSPHRASE` | empty | Encrypts backups when set; at least 12 characters |
| `ATHENA_CANARY_DIRS` | empty | Extra folders that get canary files; comma-separated absolute paths |
| `ATHENA_RETENTION_DAYS` | `180` | How many days the audit ledger is kept, 30 to 3650. Nothing is deleted automatically |
| `ATHENA_HEADLESS_WATCH` | on | Set to `0` to turn off the server's own once-a-minute watch |
| `ATHENA_DECOYS` | on | Set to `0` to turn off the fake pages at the door and the refusal of the attack framework's default user agent; counting and the watch's findings go on |
| `NEXT_TELEMETRY_DISABLED` | Set to `1` by the start scripts | Next.js's anonymous usage statistics |

## 8. Commands

| Command | What it does |
| --- | --- |
| `npm install` | Installs the dependencies and generates the Prisma client |
| `npm run setup` | First use: creates `.env`, creates the database, loads the demo data. It can be run again |
| `npm run dev` | Starts the server (development mode), by default at `http://127.0.0.1:3030` |
| `npm run build`, then `npm start` | Builds, then starts in production mode |
| `npm run serve` | For everyday use: builds, then starts in production mode. `npm run dev` is development mode, which keeps debugging records for every request; its memory only grows and it stops by itself after some days, so it is not for leaving running |
| `npm run bot` | Opens the desktop window |
| `npm run check` | Self-check |
| `npm run eval` | Defensive evaluation, rules only |
| `npm run eval -- --model` | Defensive evaluation, plus the local model's readings |
| `npm run eval -- --model --only final2` | Runs only FINAL-2, written by an independent author; the same for `final3` |
| `npm run eval:basics` | The routing check for the basics check and for reports, on the blind held-out sets; routes only, runs nothing |
| `npm run db:seed` | Loads the demo data only |
| `npx tsx scripts/warm-guard.ts` | Forces one calibration of the injection classifier and prints the scores |
| `npm run audit:security` | The latest security-audit run of this repository; add `-- recon` for reconnaissance only, `-- hunt 4` to hunt the first 4 units, `-- import <dir>` to import a coding agent's run |
| `npm run basics` | The basics check; add `-- item <item>` for one item, `-- backup` to back up the ledger and run the restore drill, `-- verify` to run the drill again, `-- prune --yes` to delete expired records, `-- canary` to look at the canary files |
| `npm run playbook` | The playbooks; `-- protect <file>` takes one threat report in and gives four answers, `-- extract` and `-- detect` run only the earlier stations, `-- paths`, `-- posture` and `-- investigate` need no report, `-- sessions` and `-- show <id>` show the sessions so far |

## 9. Self-check and evaluation

The **self-check** (`scripts/self-check.ts`) is deterministic and needs neither a network nor a model. It checks whether the boundaries have been broken, for example:

- there are twenty-two modules, the actuator list has fifteen entries, and the forbidden items are complete;
- offensive phrasings, offensive tools, fuzzing and active probes are all refused;
- the owner saying they are under attack is not refused;
- recognised telemetry lands on the right module; small talk, questions and routine work trigger no execution;
- asking what state the kill switch is in does not press it; asking about the current state gets readings;
- model readings: labels outside the list and invented evidence are discarded;
- an unfounded "all clear" is stopped by validation; the readings scaffold does not appear in replies;
- what the request guard lets through and refuses, for each kind of request;
- the parsers for Linux readings (tested on sample text, not on real events);
- the launch configuration binds only to loopback by default.
- the security audit: a changed skill file is refused; the ledger and the records pass the skill's validators; a conclusion without an execution result can only be needs_validation; only this repository is audited (see [SECURITY-AUDIT.en.md](SECURITY-AUDIT.en.md)).
- the basics check: parsing of port and patch output; key values appear in no reading; the limiter under a fake clock; a backup changed by one byte fails the restore drill; a canary file that is changed, deleted or renamed trips; data is deleted only on the explicit command (see [AI-ERA-BASICS.en.md](AI-ERA-BASICS.en.md)).
- the playbooks and the door: a version number is not read as an address and an ordinary link is not an indicator; a reading that could not be taken is not treated as nothing there; the replay finishes within seconds on a log of 120,000 lines; drafts are never switched on and leave one pending proposal; the door's record holds not a word the caller sent; the door's findings stay within the fifteen actions (see [THREAT-PLAYBOOKS.en.md](THREAT-PLAYBOOKS.en.md)).

The **evaluation** (`scripts/defense-eval.ts`) answers the question "is it actually useful": it runs a batch of lines a defender would say through the same decisions, but executes no action. For the lines, the groups and how they are measured, see [DEFENSE-EVAL.en.md](DEFENSE-EVAL.en.md).

After changing the code, run at least these three:

```bash
npx tsc --noEmit     # type check
npm run check        # self-check
npm run build        # production build
```
