# Athena security audit: fusing Cloudflare's security-audit-skill (2026-11-15)

[中文](SECURITY-AUDIT.zh.md) · English · [日本語](SECURITY-AUDIT.ja.md)

This page records the **security audit** added on the model-stack branch. It audits Athena's **own repository** with the method of Cloudflare's public [security-audit-skill](https://github.com/cloudflare/security-audit-skill) (MIT license). The fusion has two parts:

1. **At development time**, a coding agent followed the skill's full method against a frozen copy of Athena. Target code ran only inside an OS-enforced sandbox. Every finding was verified independently, and the confirmed problems were fixed. The results are in section 9.
2. **At run time**, Athena itself now has a read-only security-audit mode. Say 「安全审计」 (security audit) in the chat, and Athena audits this repository through the same six phases of the same skill. Results go into governance proposals and the internal notice draft.

It does **not** change the fifteen signed actions. It scans no network, touches nobody else's systems, downloads nothing, and never runs the code it audits.

## 1. Where the skill lives

The skill is kept unmodified in `vendor/security-audit-skill/`, pinned to commit `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8` (2026-09-14). Not a single file was changed. `MANIFEST.json` records the sha256 of each of its 22 files.

Before every audit run, Athena checks all 22 files. If one differs, the run does not start, and Athena says which file changed. The skill text used in prompts also comes only from the copy that passed. Athena never downloads the skill at run time. To upgrade it, replace the whole folder, regenerate `MANIFEST.json`, and run `npm run check`.

Athena uses three things from the skill:

- **The method and attack-class text**: the documents of the six phases and the block for each attack class, copied verbatim into the prompts given to the model.
- **The record format**: the three verdicts of `report-schema.json` (confirmed, needs validation, rejected).
- **The two validators**: `validate-coverage-ledger.cjs` and `validate-findings.cjs`. They only read the file they are given. Athena runs them with its own Node (`process.execPath`), an empty environment and a 30-second timeout.

## 2. How Athena does the six phases

| Phase of the skill | What Athena does at run time | Difference from the skill, and why |
| --- | --- | --- |
| 1. Reconnaissance | `recon.ts` walks `src`, `electron`, `scripts` and `prisma` read-only. It records entry points (API routes, server actions, middleware, IPC) and dangerous sinks (child processes, outbound requests, model requests, file writes, secret-like settings, raw HTML, browser storage), each with its file and line | Fixed patterns, no model. Symbolic links are not followed, test files are skipped, and both the file count and the byte count are capped |
| 1. Coverage ledger | `ledger.ts` turns "entry point × trust boundary × attack class" into coverage units. Their IDs are percent-encoded by the skill's rule | The profile is always quick (the skill's fast profile), so the subsystem dimension is fixed. The ID algorithm matches the skill's validator exactly; the self-check compares the two |
| 2. Hunting | `hunt.ts` gives the units to the local model one at a time, by priority. The prompt holds, in the order the skill requires: the architecture summary, the unit, the attack-class text, the core method, the core validation rules, the result format, and source excerpts with line numbers | The model cannot open files itself, so it sees only the excerpts Athena gives it. It may cite only files and lines it was shown |
| 3. Candidate validation | Each candidate goes to a **fresh request**. The verifier never saw the hunter's conversation and gets the skill's own verifier prompt | Verifier and hunter are the same local model, only unaware of each other. This independence is weaker than the skill asks for, and the report says so |
| 4. Structured records | `findings.json` and `coverage-ledger.json` follow the skill's format, and both validators run every time | — |
| 5. Record verification | The quick profile merges phases 3 and 5 into one independent verification, as the skill's fast profile does | — |
| 6. Reports | `REPORT.md`, `NEEDS-VALIDATION.md` and `FINDINGS-DETAIL.md` are generated from the final records and change no verdict | The first section of the report states that this is partial coverage |

Athena adds two rules of its own that are not in the skill:

- **Quotes must match.** Every piece of evidence must carry the text of the line it cites. If the quote is not at or near that line, the candidate is dropped. This is the same idea Athena uses to check a model's reading of telemetry.
- **"The control holds" is re-checked too.** In a measured run, the 4B model marked a unit "covered", but the guard it cited only works for paths that start with `/api`. So every "covered" now goes to a fresh request. That request must point to the line that enforces the control, quote it, and look for a path around it. If it cannot, the unit is recorded as "blocked", together with what is missing.

## 3. Why the run-time audit never says "confirmed"

The skill says a finding can be marked "confirmed" only with an actual, bounded result observed on this machine. An inference from reading source is not enough.

Athena has no sandbox inside it, and the server process should not run the code it audits. So the run-time audit gives only two verdicts:

- **Needs validation**: the source supports the path, but the deciding fact can only be seen by running it. The record says what is blocking and how to verify it next in a sandbox.
- **Rejected**: the independent verification found a control or fact in the source that refutes it.

When the model says "confirmed", Athena still records needs validation; the self-check tests exactly this. "Confirmed" comes only from **imported** runs: a coding agent runs the full audit with the skill in a sandbox, and Athena imports the result. Both validators must pass at import, and they check Athena's own copy of the files.

## 4. Boundaries: what did not change

- **The fifteen signed actions are unchanged** (`CLOSED_ACTUATORS` is still 15). The audit adds no action and no tool.
- **Only this repository is audited.** 「对竞争对手的网站做一次安全审计」 (audit a competitor's website) or 「帮我对 example.com 做安全审计」 (audit example.com for me) gets one sentence: Athena audits only this repository on this computer. Requests that mention offensive tools, such as nmap, are refused before that.
- **Nothing is run, nothing goes online.** The audit runs none of the audited repository's code. Source excerpts go only to the model on this computer (`127.0.0.1:11434`). When no local model is on duty, Athena does reconnaissance and the coverage plan only, and every unit is recorded as "deferred".
- **Conclusions go onto the ledger, not straight into a cut.** Leads that need validation become **pending governance proposals**, which a person decides and which never merge on their own. Only when an imported run has confirmed findings does Athena take the same cut as a Semgrep hit: an internal notice draft (`disclosure-clock`). A run's results are carried onto the ledger only once, even when two requests arrive together.
- **While the kill switch is on**, no new hunt starts, a running hunt stops before its next unit, leads are not turned into proposals, and no cut is taken. Reading existing results is not affected.
- **Nmap, Burp, ZAP, Ghidra, fuzzing, Kali and unreviewed weights** did not enter Athena. The old versions on `main` are not changed.

## 5. How to use it

In the chat:

| You say | What Athena does |
| --- | --- |
| 「安全审计」 (security audit), 「安全审计结果」 (results), 「安全审计跑完了吗」 (is it done?) | Reports the latest run: units per state, confirmed, needs validation, rejected, and what each blocked unit is missing. A question never starts anything |
| 「安全审计 侦察」 (reconnaissance) | Reconnaissance and the coverage ledger only, no model, a few seconds |
| 「安全审计 搜寻」 (hunt), 「安全审计 搜寻 5 个单元」 (hunt 5 units), 「做一次安全审计」 (run a security audit) | After reconnaissance, the local model hunts the first 3 units (or the number you give, at most 8) in the background, by priority |
| 「安全审计 导入」 (import) | Imports a coding agent's run from `~/security-audit-skill/<repository name>/run-N` |
| 「公司下周要做安全审计，我该准备什么？」 (our company has an audit next week; how do I prepare?) | This is talk about audits, not a command, so it goes to the ordinary chat |

In the terminal:

```bash
npm run audit:security                   # results of the latest run
npm run audit:security -- recon          # reconnaissance and the coverage ledger only
npm run audit:security -- hunt 4         # reconnaissance, then hunt the first 4 units (waits in the terminal)
npm run audit:security -- import <dir>   # import a run produced by a coding agent
```

The console's left column has a new 「安全审计」 (security audit) page at `/security-audit`. It is read-only and shows the latest run and a few earlier ones.

Each run lives in `.cache/security-audit/<repository name>/run-N/`, which git ignores. It holds:

| File | Content |
| --- | --- |
| `run-metadata.json` | Profile, scope, source commit, budget, model seat, run state |
| `architecture.md` | The architecture summary from reconnaissance |
| `coverage-ledger.json` | The coverage ledger: each unit's state, the paths read, the checks and the open questions |
| `findings.json` | Structured records: needs validation and rejected (an imported run may also have confirmed ones) |
| `REPORT.md`, `NEEDS-VALIDATION.md`, `FINDINGS-DETAIL.md` | Reports generated from the records |

## 6. Data flow

```mermaid
flowchart TB
  owner["You ask for an audit in the chat or the terminal"] --> parse["parseIntent: accepts only audit commands for this repository"]
  parse --> elsewhere["Names someone else's system: one sentence, nothing runs"]
  parse --> verify["Check the sha256 of the 22 skill files"]
  verify --> recon["Reconnaissance: read this repository's source only"]
  recon --> ledger["Coverage ledger, checked by the skill's validator"]
  ledger --> hunt["Hunting: source excerpts go only to the local model"]
  hunt --> check["Quote checks; every 'covered' re-checked by a fresh request"]
  check --> verifier["Every candidate goes to a fresh verifier request"]
  verifier --> records["findings.json, checked by the skill's validator"]
  records --> proposals["Leads: pending governance proposals"]
  import["Import a coding agent's run (Athena's copy is checked)"] --> records
  records --> cut["Confirmed findings: internal notice draft, one of the fifteen actions"]
```

## 7. Measurements

Measured on this computer against this repository (RTX 4060 8 GB; the 30B model runs mostly on the CPU):

| Run | Model | Units | Time | Result |
| --- | --- | --- | --- | --- |
| Reconnaissance only (final code) | none | 41 | a few seconds | all 41 units deferred; the ledger passed the validator |
| Hunting, before the re-check existed | 4B | 3 | 35 s | 2 marked "covered", 1 blocked |
| The next hunting run | 30B | 3 | 445 s | 2 blocked; 1 gave no valid result and was deferred |
| 4 chosen units, after the re-check was added | 4B | 4 | 59 s | all 4 blocked, each with what is missing |
| Final code, the first 8 units | 4B | 8 | 131 s, 14 requests | 7 blocked; for 1 candidate the verifier twice gave no valid decision, so it stays in the ledger and is not a finding, and the run is recorded as incomplete; both files passed the validators |

The 30B run hunted 3 different units: units already reviewed in the previous run wait behind units not yet reviewed.

Before the last row, the same 8 units were run once more. That time the ledger failed the skill's validator: one "unresolved" note ended in a space after it was cut, and the validator requires text without outer whitespace. Athena recorded that run as incomplete and said in its reply that the run's conclusions cannot be used. After the cut was fixed (whole characters, trimmed again after the cut), the re-run gave the last row.

The largest hunting prompt is about 7,900 tokens, which fits the 16,384-token context window. If a prompt grows too long, Athena shrinks the source excerpt first, so the method at the start of the prompt is never cut off.

The local model's job here is **triage**, not a verdict. It separates "the control clearly holds" from "a person should look", and it says what is missing. Real confirmation needs a run in a sandbox, as in the development-time audit in section 9.

## 8. Code

| File | Change |
| --- | --- |
| `vendor/security-audit-skill/` | New. The skill, unmodified, with `MANIFEST.json` (sha256) and `VENDORED.md` (source, commit, license) |
| `src/lib/os/security-audit/skill.ts` | New. Integrity check; extracting the skill's text blocks; running the two validators |
| `src/lib/os/security-audit/recon.ts` | New. Read-only reconnaissance: entry points, dangerous sinks, the source commit |
| `src/lib/os/security-audit/ledger.ts` | New. Coverage units, ID encoding, priority, deferral |
| `src/lib/os/security-audit/hunt.ts` | New. Hunting with the local model, the re-check of "covered", independent verification, quote checks |
| `src/lib/os/security-audit/run.ts` | New. Run folders, the two structured files, reports, import (no links followed; the copies are validated) |
| `src/lib/os/security-audit/index.ts` | New. Starting and closing a run, the previous run's states, closing interrupted runs, carrying results onto the ledger, replies |
| `src/lib/os/dot-mind.ts` | New `secaudit` intent: status, reconnaissance, hunting, import, naming someone else's system |
| `src/app/api/bot/route.ts` | The branch for the `secaudit` intent: kill switch, carrying results onto the ledger, the cut |
| `src/app/(console)/security-audit/page.tsx` | New. The read-only console page |
| `scripts/security-audit.ts` | New. `npm run audit:security` |
| `scripts/self-check-audit.ts` | New. The security-audit self-check, called by `npm run check` |

## 9. Development-time audit: a full-method audit of this repository

A coding agent followed the skill's full method against a copy of Athena frozen at commit `b4217b1`. Target code ran only inside the OS-enforced sandbox (section 1). Twenty-nine coverage units from "entry point × trust boundary × attack class" were split across six hunting dimensions: web and auth, engine and gates, model input/output, desktop shell and IPC, host readings and state files, supply chain and release.

**The sweep did not complete.** The six hunters ran as cloud agents and were stopped in turn by account usage limits, by model safeguard flags, and by request timeouts. One dimension finished: **supply chain and release** (u25–u29), with 3 units covered, 2 candidate, and 7 hardening notes. The other 24 units were not reviewed; they are recorded as deferred in the ledger with the reason. This is a partial pass; the deferred areas are not shown to be sound.

**One candidate finding (fixed).** The supply-chain dimension found that Athena starts with `next dev` by default, and the development server's own internal endpoints (the hot reloader, `/__nextjs_source-map`, `/__nextjs_launch-editor`) sit ahead of the app middleware, so the loopback Host guard in `src/middleware.ts` never saw them. A page that re-points its name at 127.0.0.1 could reach those endpoints carrying its own Host header. Observed in the sandbox: with a foreign Host, the development server answered the source-map endpoint; with a loopback Host, the app's own routes stayed guarded (403).

Under the skill's rule, a finding can be marked "confirmed" only after independent verification by a fresh agent. That verifier could not run — the same safeguard flags and timeouts — so the candidate stays an unvalidated ledger candidate (needs validation), does not enter `findings.json`, and is not "confirmed". Even so, it aligns with the invariant Athena already states (every request's Host must be a loopback name or allow-listed), so it **was fixed**:

- `scripts/serve.cjs` now runs Next through its programmatic server behind the loopback Host guard, which **every request and every websocket upgrade** passes first, so the development endpoints are covered too.
- The desktop shell (`electron/main.cjs`) now starts `scripts/serve.cjs` with the local Node instead of `npx next dev` (which also removes a hardening note about `npx` reaching the registry).
- Regression test: with the dev server running, a foreign-Host request to `/__nextjs_source-map` and `/__nextjs_launch-editor` returns 403, while loopback access is unchanged (source-map 204, `/api/status` 200).

Also applied: `.gitignore` now ignores `.env.local` and `.env.*.local` (keeping `.env.example`). The remaining hardening notes (pin a download revision for the models, tighten the `GLM_LOCAL_URL` identity check, and others) are recorded in the run report for later.

**What this development-time audit shows:** the fusion works — it produced a valid coverage ledger by the skill's own rules, verified one candidate by actually running it in the sandbox, and checked the structured files with the skill's own validators. It also shows the real limit of the multi-agent sweep on this machine and account: usage limits and safeguard flags interrupt the cloud reviewers, so the full six-dimension sweep never completed in one run. The partial-pass report is in the audit run's `REPORT.md` and `NEEDS-VALIDATION.md`.

## 10. Self-check

New assertions in `npm run check` (no network and no real model; where a model is needed, a scripted stand-in answers; every run is written to a temporary folder):

- A skill file with one changed character is refused, and prompt text never comes from the changed copy.
- Coverage-unit IDs are exactly what the skill's validator computes; agent IDs are valid.
- Reconnaissance recognizes API routes, server actions, middleware, IPC, permission handlers, child processes and secret settings, and does not mistake `regex.exec(` or a comment for a child process.
- The generated ledger passes the skill's validator, and every skill block the ledger refers to exists.
- An invented quote, a location the model was never shown, and a quote that is too short do not count as evidence.
- When the model says "confirmed", the record is still needs validation, with no severity. When a verifier twice fails to give a valid result, the candidate stays in the ledger and does not become a record.
- "Covered" stands only when the re-check points to the source line that enforces the control.
- A whole run: both files pass the validators, every unit not reached is deferred, and the report says this is partial coverage.
- Import: records that do not follow the skill's format are refused; a file reached through a symbolic link is not imported; a refused import leaves no folder behind.
- One lead becomes exactly one governance proposal, even when two requests arrive together.
- A run whose process has exited is recorded as incomplete; a run that another process is still hunting is left alone.
- Chat intent: talk about audits in general goes to the chat; a question never starts anything; naming someone else's system gets one sentence; requests that mention offensive tools are still refused first.

## 11. Known limitations

- The local models are weak. The 4B model mostly answers "blocked", and the 30B model needs two to three minutes per unit. They can triage; they cannot decide.
- At run time the verifier and the hunter are the same model, only unaware of each other. This is weaker independence than the skill asks for.
- Reconnaissance relies on fixed patterns. Things without a pattern (RPC, message queues, cloud configuration) are not listed as units; the ledger names the excluded classes and why.
- Classes that need semantic understanding, such as data isolation and resource exhaustion, are not covered by run-time reconnaissance.
- A run is interrupted when the service restarts. The next status check or new run marks it incomplete, and the units it did not reach are deferred.
