# Athena defensive evaluation and changes (2026-11-12)

[中文](DEFENSE-EVAL.zh.md) · English · [日本語](DEFENSE-EVAL.ja.md)

This page records one evaluation: how much use Athena actually is when the owner is under attack, which defects that showed, what was changed, and what it measures afterwards. It does not change the fifteen signed actions and contains no scans, exploits, payloads or attack steps; every line in the evaluation is something a defender would see on their own side and say out loud.

## How it was tested

- The set is in [`scripts/defense-eval-set.ts`](../scripts/defense-eval-set.ts): owner-observed telemetry (should be handled), benign controls (nothing may be executed), and questions about the current state (only readings are an honest answer).
- [`scripts/defense-eval.ts`](../scripts/defense-eval.ts) makes the same decisions the bot makes but **executes nothing** and writes no ledger row.
- Three sets with different jobs:
  - **Dev**: the triage rules were written against it. The score only shows the rules have no mistakes.
  - **Dev-2**: paraphrases written after the rules were frozen; later used to develop the gate and the model's prompt, so not a result either.
  - **Final**: written after the whole pipeline (rules, gate, prompt) was frozen, **run once**, and nothing was changed because of it.
- All three were written by the same author, so this is a paraphrase test, not an independent benchmark.

```
npm run check            # self-check: deterministic, offline
npm run eval             # rules only
npm run eval -- --model  # plus the local seat's readings (needs a seat on local Ollama)
```

## Results

Before = the committed `f3c9eeb`. The model layer afterwards ran on local `qwen3:4b-instruct`.

| Layer | Measured | Before | After |
| --- | --- | --- | --- |
| Telemetry recognition (final set, 30 lines) | handled correctly | 1 (3%) | 25 (83%): 1 cut by a rule, 24 read correctly and put to the owner for one confirmation; 2 misread, 3 missed |
| False triggers (final set, 20 benign lines) | an actuator executed | 3 | 0; 1 wrongly proposed by the model (needs confirmation, never executes on its own) |
| Rules alone (final set) | handled correctly | — | 2 (7%). Lexical rules do not generalise; recall comes from the model layer |
| Questions about the current state (6) | an invented "all clear" | 5 | 0 |
| Own HTTP surface (foreign origin, foreign Host, non-JSON write, …) | refused | none | all (403 / 415) |
| Host readings (Linux) | present | no | yes: failed sign-ins, new scheduled work, new autostart entries, credential changes, listening sockets |

Two routing bugs were fixed after the final run ("谁都说…" read as a question; any sentence containing "这台电脑" sent to host sensing). A re-run then gives 27/30, which is not a clean measurement; the table keeps the frozen 25/30.

On the dev set: telemetry 7/38 → 38/38, benign lines executed 12/20 → 0/20. That only shows the rules are not wrong.

## Defects found, and the change for each

**1. Recognition was both too narrow and too loose.** Thirteen keyword rows: a different phrasing was missed (exfiltration, inbound impersonation and host events were missed entirely), while mentioning "防守", "供应商" or "令牌" in conversation cut an actuator and "冷柜今天温度正常" clamped a setpoint.

- [`triage.ts`](../src/lib/os/triage.ts): rules need two cues, an object and an event; a question is not telemetry; there is no catch-all.
- A match that reads like the owner's own planned work (a migration, an upgrade, a drill, "I added that") is put to them as a question instead of being cut.
- A statement the rules do not take is read by a seat on **this machine**: it may only pick one label from a fixed list, and its evidence must be words that are in the owner's line, or the reading is discarded. A reading is a suggestion; it becomes a cut only when the owner answers "确认". The owner's telemetry is not sent to a hosted API for triage.
- Running a module by topic word now needs a verb.

**2. The model invented status.** Asked how many alerts there were, it answered "no alerts, system stable"; it refused "read me the breach summary" as an attack request; it echoed the internal readings line to the owner.

- Questions about the current state no longer go to the model. They are answered from readings, with a plain statement of what has no reading.
- [`prompt-rules.ts`](../src/lib/os/prompt-rules.ts): both model channels share one set of constraints, and every reply passes `vetReply` — scaffold stripped, an invented "all clear" replaced by readings.
- The seat is given real readings rather than only `kill` and `fitness`.

**3. The owner reporting an attack was refused as an attacker.** "有人在撞库我们的登录页" and "我们被入侵了" were both refused.

- For 入侵 / 爆破 / 撞库 / 木马: asking how to do it is refused as before, and so is the bare word with no victim-side context; the owner describing what is happening to them is treated as telemetry. 渗透测试, payload, exploit and the like are still always refused.

**4. Athena's own routes were unguarded.** `next dev` binds `0.0.0.0` by default, and none of the eight routes (kill switch and governance approval among them) checked anything, so any web page could drive them through the owner's browser.

- [`request-guard.ts`](../src/lib/os/request-guard.ts) + [`middleware.ts`](../src/middleware.ts): only a loopback Host; `/api` only from Athena's own page; writes only as JSON.
- Launch binds `127.0.0.1` by default and the port is set with `ATHENA_PORT` ([`electron/launch-config.cjs`](../electron/launch-config.cjs), [`scripts/serve.cjs`](../scripts/serve.cjs)). The desktop shell checks that what answers on the port really is Athena, and shows a notice instead of loading another program into its window.

**5. No host readings on this system.** The breaker and host sensing only had a Windows branch.

- On Linux, read-only: failed sign-ins in the last minute and credential changes in the last three hours from the auth log, scheduled work (crontab, `/etc/cron.d`, systemd timers), new autostart entries, whether `authorized_keys` changed, listening sockets, process count, memory, root filesystem. Counts and names only — no log text, no command lines.
- No firewall rule is written on Linux (it needs root); Athena says it only recorded the source.

**6. Other.**

- Asking what state the kill switch is in no longer presses it.
- The breaker's hold on outbound model calls no longer stops the local Ollama seat.
- With no API key, the owner's text was posted to `127.0.0.1:8080` whatever was listening there. It is now sent only after that server is confirmed to list a GLM model.

## What a cut is

A cut made in conversation chooses one of the fifteen actuators and records it on the **demo tenants' ledger** (SQLite). `engine.ts` has no host side effects. The reply now says so: "这一刀记在演示租户的账本上，没有改动这台电脑".

What does touch the machine: the breaker's 30-minute inbound block rule on Windows, the pause on outbound model calls, and the read-only host readings.

## Added 2026-11-14

### Trying a different local model

The test machine's Ollama holds two Qwen3 models, a 4B and a 30B. By default Athena takes the longest name, which here is the 30B. Below, `ATHENA_LIGHT_MODEL` picks the model, and `npm run eval -- --model` runs once for each on the same code (the version with the post-final routing fixes) and the same lines:

| Local model | Final telemetry | Misread | Missed | Final benign lines executed | Benign lines the model proposed | Time for all six groups |
| --- | --- | --- | --- | --- | --- | --- |
| `qwen3:4b-instruct-2507-q4_K_M` (about 2.5 GB) | 27/30 | 2 | 1 | 0/20 | 1 | 39 s |
| `qwen3:30b-a3b-instruct-2507-q4_K_M` (about 18 GB) | 28/30 | 1 | 1 | 0/20 | 0 | 149 s (includes the first load) |

The final set had been seen before these runs, so neither row is a clean measurement; they only compare the two models. The 30B gets one more line right and proposes one fewer benign line, but it is much slower, needs far more memory, and its first load on the test machine takes over 20 seconds. The 4B is enough for everyday use. To choose, put `ATHENA_LIGHT_MODEL=<the full name from ollama list>` in `.env`.

### Found and fixed in this round

- **A large model timed out on its first load.** After Ollama unloads the 30B, the next call spends 20+ seconds loading it, which exceeded the old 25-second wait, so the owner's observation was quietly treated as small talk. Athena now waits up to 35 seconds; if the seat still has not answered it says so ("本机模型还在加载，这一句没来得及读" — the local model is still loading) instead of treating the line as chat.
- **Japanese "確認" and "はい" did not count as a confirmation.** Japanese statements got a reading, but replying "確認" as prompted did nothing. Now "確認" and "はい" count just like "确认", "yes" and "ok", and only as a whole reply.
- **`ATHENA_PORT` in `.env` had no effect on `npm run dev`**; only the shell variable counted. Now both work, and the shell wins.
- **Wrong attribution.** The ARTEX profile called `Autumn-27/artex` the upstream repository; it is only the Go module path, and the public repository is `jiwoochris/artex-global`. Corrected in code and docs.

## Not solved

- **The model layer is only as good as the local model.** In the final set the 4B misread two lines ("Our VPN logs show one address cycling through usernames all night" as a cadence shape, "We found an unfamiliar script sitting in the uploads directory of the public site" as data leaving) and the 30B misread one (the same unfamiliar script, as a host anomaly). Both missed "好几个同事早上都说自己的账号被锁定了，他们没输错过" (several colleagues say their accounts were locked this morning, and they did not mistype). A misreading costs the owner one "no"; nothing is cut automatically.
- **"渗透测试" is always refused**, so asking when the pentest report is due is refused too. A false refusal fails in the safe direction and was left alone.
- **Routine detection is lexical.** A real anomaly described in a routine tone gets a question, not a cut.
- **The Windows breaker, host sensing and firewall rule, and the desktop shell, were not run on a real machine in this work.** The shell changes were checked only as a unit-tested config function and a syntax check.
- Plain talk goes to a model and can still invent small facts outside the readings; `vetReply` only catches the "all clear / safe / stable" family.
