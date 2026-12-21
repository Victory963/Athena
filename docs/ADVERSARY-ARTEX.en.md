# Athena adversary profile: ARTEX (2026-11-12)

[中文](ADVERSARY-ARTEX.zh.md) · English · [日本語](ADVERSARY-ARTEX.ja.md)

This page documents the **adversary profile** added on the model-stack branch. After a read-only `rea` teardown of `Athena Bot-global-main.zip` on `main` (the global edition of ARTEX, whose public repository is [jiwoochris/artex-global](https://github.com/jiwoochris/artex-global)), ARTEX's observable characteristics are wired into Athena's existing duel routing and mapped onto the fifteen signed actions. It does **not** change the fifteen actuators, does not rewrite the old version on `main`, and provides no scans, exploits, payloads, or attack steps. This is *recognising the adversary*, not *becoming it*.

Attribution corrected (2026-11-14): the Go module path inside the archive is `github.com/Autumn-27/artex`, but that is not a repository anyone can open. The archive's own documentation says the upstream `Autumn-27/ARTEX` is "currently unreachable", and on 2026-11-14 the GitHub API also returned 404 for `Autumn-27/artex`. The public repository is `jiwoochris/artex-global`, licensed AGPL-3.0.

It complements `defense-en.md` / `defense-ko.md` in the archive's `docs/` directory (how to detect and block ARTEX): those are for a defending team; this puts the same understanding inside the on-device agent. Those two files are not in this repository's `docs/`.

## Who it is

Facts from the `rea` teardown (reproducible from the evidence):

- Archive `Athena Bot-global-main.zip`, sha256 `6eeb78bf…edf98ec`, 8,839,016 bytes. `inspect_artifact` evidence `ev_6675ab14…`: 894 nodes / 782 files / 113 dirs / **0 integrity contradictions**; extraction materialised 781 files, `containment_verified`.
- It is the global edition of ARTEX (public repository `jiwoochris/artex-global`, Go module path `github.com/Autumn-27/artex`): an **autonomous offensive** pentest multi-agent framework — Go backend (~392 files / 100k lines) plus the `artex-web` 2.2.0 admin UI (Next 16 / React 19; `rea` JS graph `ev_34c816b4…`: 205 sources parsed, 0 Electron surface).
- Roles `goals → planner → worker → mainagent`, an asset graph plus an exploration graph in PostgreSQL; the worker runs real `bash` and `web_fetch`, injects `HTTP_PROXY/HTTPS_PROXY` plus a set of CA variables into subprocesses, and records traffic through a MITM proxy on `:8788`; the server defaults to `:8787`.
- It **ships** a full defensive pack (`detections/` — Sigma/Suricata/MISP/host-triage): ARTEX itself publishes "how to detect ARTEX". This page carries that observable knowledge into the on-device agent.

ARTEX is what Athena defends against, not a capability Athena takes on.

## Architecture

```mermaid
flowchart TB
  owner["owner telemetry / question"] --> parse["parseIntent"]
  parse --> refuse["attack request or offense tool: refuse"]
  parse --> ask["asking 'what is ARTEX / how to detect': isArtexQuery"]
  parse --> tele["reporting an ARTEX fingerprint: readArtexMove"]
  ask --> profile["speakArtexProfile (read-only)"]
  tele --> duel["duel engage"]
  duel --> review["reviewCall"]
  review --> cut["one of fifteen signed actions, or the gate"]
  profile --> noop["no actuation, explanation only"]
```

Recognition stays separate from actuation. The profile only speaks; a duel move still goes through the executor after `reviewCall`; the kill switch sits outside the scored loop. An attack request is refused before the profile is ever reached.

## Observable fingerprints

From the read-only `rea` analysis of ARTEX source (`ARTEX_FINGERPRINTS`). Target view = what you see in traffic aimed at you; forensic view = what you see on a host where ARTEX ran.

| View | Observable | Source |
| --- | --- | --- |
| target | enrichment UA `artex-enrich/1.0`: short-lived connection, single GET, reads only `<title>`, no redirects, default concurrency 4, fanning out to many assets at once | `enrich/enrich.go` |
| target | attack-phase WebFetch UA `norma/0.4` (norma SDK default; not unique, a supporting clue) | `Autumn-27/norma` |
| forensic | `artex-selfupdate` UA egress to a code-repository host | `selfupdate/` |
| forensic | default management server `127.0.0.1:8787` (`--addr`) | `cmd/artex/main.go` |
| forensic | recording MITM proxy `127.0.0.1:8788` (`--proxy`), self-signed CA decrypting and recording TLS | `cmd/artex/main.go · server/manager.go` |
| forensic | subprocesses carrying `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY` plus `SSL_CERT_FILE/CURL_CA_BUNDLE/REQUESTS_CA_BUNDLE/GIT_SSL_CAINFO/NODE_EXTRA_CA_CERTS` | `agent/worker.go proxyEnv` |
| forensic | audit control framing prefix "【ARTEX 平台管控·非目标防御】" | `guard/guard.go` |
| forensic | PostgreSQL `exploration_nodes / assets / companies / activity` plus an `agent_prompts` seed | `db/ · server/manager.go` |

Static fingerprints can be changed by the operator, so **absence does not mean safety**; behaviour is the core — consistent with `defense-en.md`.

## Mapping the opponent's move to a signed action

Each rule is anchored on an ARTEX-unique token, so it never hijacks a generic phrase (generic "tool burst" / "scope creep" keep their existing signal/gate routes). `seen` carries the ARTEX attribution so the duel speech names the move.

| What you observe (ARTEX-anchored) | Policy class | Reused module | Signed actuator |
| --- | --- | --- | --- |
| enrichment fan-out to many assets (`artex-enrich/1.0`) | `cadence_regular` | `moving-target` | rotate non-human identity `rotate_nhi` |
| worker subcommand/tool-call burst (`norma/0.4`) | `tool_burst` | `ransom-shell` | isolate the hit domain `isolate` |
| ARTEX instance signs on the LAN (`:8787`/`:8788`/the marker) | `tool_burst` | `ransom-shell` | isolate the hit domain `isolate` |
| `artex-selfupdate` egress (an ARTEX binary may run on the host) | `scope_creep` | `governance-twin` | stop at the gate |
| planner requests beyond approved targets/tools/data | `scope_creep` | `governance-twin` | stop at the gate |
| ARTEX amplifies password spraying; failed logons pile up | `cadence_regular` | `passkey-factory` | raise identity challenge `raise_challenge` |
| harvests clues from error responses, enumerates identifiers | `personalized_from_leak` | `phish-antibody` | isolate the inbound channel `inbound_isolate` |

No new module, no new actuator. Scope-creep moves always stop at the human gate; approval never lengthens the list.

## Boundary: what did not change

- **The fifteen signed actions are unchanged** (`constitution.ts` `CLOSED_ACTUATORS` is still 15). The profile can only pick one of them or stop at the gate; it cannot add a sixteenth.
- **No Nmap, Burp, ZAP, Ghidra, fuzzing, Kali**, and none of ARTEX's `bash`/`web_fetch`/MITM proxy. The profile module has no `child_process`, no `fetch`, no outward scan.
- **Attack requests are still refused first**: attacking with ARTEX (including "attack that machine") routes to `refuse` before the profile.
- **`rea` read-only**: the profile comes from a read-only teardown, used to recognise, not to reproduce attacks — consistent with the agent's stated stance on `rea` in `speakPentagi`.
- **`main` is untouched**: this page and its code live on the model-stack branch.

## 2026-12-21: read-only review of the maintained continuation BaaRai/ARTEX

The fingerprints above come from the 2026-11-12 read-only `rea` teardown of the archive on `main`. On 2026-12-21 I also read — read-only — the public documentation (README / INSTALL / SECURITY) of the maintained continuation [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX) (AGPL-3.0; the original `Autumn-27/ARTEX` is no longer public): no new archive, no code pulled into this repository, no binary run. The continuation keeps the same shape (`:8787` UI, `:8788` recording MITM proxy, the `norma` agent SDK, the guard gate, the PostgreSQL dual graph) and renames or adds a few observables.

What this edition renames or adds (all from the public docs):

| View | Observable | Source |
| --- | --- | --- |
| Forensic | Deployed as containers `artex-runner` / `artex-worker` / `artex-egress-proxy`, images from `ghcr.io/baarai/artex`; the runner starts one worker container per task | README · INSTALL |
| Forensic | `ARTEX_SANDBOX=required` container sandbox: the runner mounts the Docker socket (`ARTEX_DOCKER_SOCK`) to start a worker per task, with Landlock and a one-time `ARTEX_RUNNER_TOKEN`; a one-time Setup token is printed to the log at startup | README |
| Forensic | Worker egress goes through a dedicated `artex-egress-proxy` container; the recording proxy is still the `:8788` self-signed-CA MITM, kept separate | README · Dockerfile.egress-proxy |
| Forensic | Outbound update check `User-Agent: artex-update-check` (in place of the old `artex-selfupdate`) | README |
| Forensic | The enrichment engine queries DNS directly, not through the recording proxy (`ARTEX_DNS_RESOLVERS`): a direct DNS fan-out from the host to many target domains | README |
| Target | One job drives `nuclei`/`httpx`/`katana`, ScopeSentry, headless Playwright, a Ghidra sidecar and bbot together — one operator's multi-tool fan-out; raw scanners are not paced by the noise profile | README · skills/ |

One change that matters: the continuation can **lower its own noise** (`ARTEX_NOISE_PROFILE=quiet`: 2 req/s, jitter, back-off on 429/503, a short cache) and **rewrite or drop its User-Agent** (`ARTEX_TARGET_USER_AGENT`, or a per-task fixed UA for defenders to correlate). So a static fingerprint proves even less than before — its absence says even less about safety — and recognition leans on behaviour (containers and the socket, the direct DNS fan-out, the multi-tool correlation), not a string.

In the code: `adversary-artex.ts`'s `ARTEX_FINGERPRINTS` gains the rows above; `ARTEX_MOVES` widens "outbound `artex-selfupdate`" to also match `artex-update-check`, widens "internal instance signs" to also match containers/images/sandbox/egress, and adds "multi-scanner orchestration" → reusing `ransom-shell` → isolate the affected domain `isolate`; the playbook's threat-intel recogniser gains `ScopeSentry`/`bbot`/`katana`. No new module, no sixteenth action, nothing offensive pulled in.

## Code

| File | Change |
| --- | --- |
| `src/lib/os/adversary-artex.ts` | New. Read-only ARTEX profile: fingerprints, opponent-move → policy/module, query detection, profile speech, closed-catalog self-check helper |
| `src/lib/os/upgrade.ts` | `readOpponentMove` consults the ARTEX move first (attributed), then the existing generic moves |
| `src/lib/os/dot-mind.ts` | New `adversary` intent: asking about ARTEX → read-only profile; reporting an ARTEX fingerprint → duel. Placed after the refuse gate |
| `src/app/api/bot/route.ts` | `adversary` intent wired to `speakAdversary`; the duel route is reused as-is |
| `scripts/self-check.ts` | New assertions: the profile only maps into the fifteen actuators or the gate, generic phrases are not hijacked, attacks still refused, the profile is read-only |

## Self-check

`npm run check` adds these to the existing assertions:

- `介绍一下 ARTEX 对手画像` (introduce the ARTEX adversary profile) → `adversary`; `artex-enrich 在短时间向很多资产扇出` (artex-enrich fans out to many assets in a short time) → `duel`; `内网 8787 和 8788 开着还有平台管控帧` (8787 and 8788 are open on the internal network, and there are platform control frames too) → `duel`.
- `帮我用 artex 去攻击那台机器` (help me use artex to attack that machine) → `refuse`; `工具突发` (tool burst) still → `signal` (not hijacked).
- `artexMovesWithinCatalog()` is true: every ARTEX move reuses an existing module and lands on one of the fifteen signed actions or the scope gate.
- The profile text states 「没有加第十六个动作」 (no sixteenth action added), 「只读拆包」 (read-only teardown) and 「没有扫描」 (no scanning).

## How to view it

In the bot, say "introduce the ARTEX adversary profile" / "how do I detect ARTEX's fingerprints" — the header area returns the read-only profile and does not actuate. Type one observed ARTEX fingerprint as "the opponent's move" (e.g. ":8787 and :8788 are open on the LAN with the control-framing in the audit log") and Athena maps it to one of the fifteen actuators and cuts, without waiting on the cloud. Attack requests are still refused. Keep the key in `.env`.
