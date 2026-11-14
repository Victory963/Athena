/**
 * Defensive evaluation. Runs the labelled, defender-side lines in
 * defense-eval-set.ts through the same decisions the bot makes, WITHOUT
 * executing anything: no actuator is cut, no ledger row is written.
 *
 *   npm run eval            rules only (deterministic, offline)
 *   npm run eval -- --model also ask the local seat for the lines the rules do not take
 *   npm run eval -- --model --only final2   only an independent held-out set (final2 or final3)
 *
 * It reports, per set:
 *   auto     the rules recognise the line and would cut (or gate) on their own
 *   confirm  the rules recognise it but it reads like planned work → asks the owner first
 *   suggest  the local model proposes a reading → asks the owner first
 *   wrong    something would be cut, but not an actuator a defender wants for that line
 *   missed   nothing happens
 */
import { parseIntent } from "../src/lib/os/dot-mind";
import { readOpponentMove } from "../src/lib/os/upgrade";
import { TRIAGE_SYSTEM, matchSymptom, readSuggestion, worthAsking } from "../src/lib/os/triage";
import { moduleBySlug } from "../src/lib/os/catalog";
import { planMtd, type PolicyClass } from "../src/lib/os/constitution";
import { askLocalSeat, stackBoard } from "../src/lib/os/model-stack";
import { BENIGN, FINAL2_BENIGN, FINAL2_TELEMETRY, FINAL3_BENIGN, FINAL3_TELEMETRY, FINAL_BENIGN, FINAL_TELEMETRY, HELDOUT_BENIGN, HELDOUT_TELEMETRY, TELEMETRY, type EvalCase } from "./defense-eval-set";

type How = "auto" | "confirm" | "suggest" | "none";
type Outcome = { how: How; kind: "cut" | "gate" | "none"; actuator?: string; via: string };

function land(policy: PolicyClass, slug: string): { kind: "cut" | "gate"; actuator?: string } {
  if (policy === "scope_creep") return { kind: "gate" };
  return { kind: "cut", actuator: moduleBySlug(slug)?.actuator ?? planMtd(policy) };
}

async function outcome(text: string, useModel: boolean): Promise<Outcome> {
  const intent = parseIntent(text);
  if (intent.kind === "duel" && !intent.prompt) {
    const move = readOpponentMove(text);
    return move ? { how: "auto", ...land(move.policy, move.slug), via: "rule" } : { how: "none", kind: "none", via: "duel" };
  }
  if (intent.kind === "signal") {
    if (intent.shape === "cadence") return { how: "auto", ...land("cadence_regular", "moving-target"), via: "signal" };
    if (intent.shape === "tool_burst") return { how: "auto", ...land("tool_burst", "ransom-shell"), via: "signal" };
    return { how: "auto", kind: "gate", via: "signal" };
  }
  if (intent.kind === "run") {
    const actuator = moduleBySlug(intent.slug)?.actuator;
    return actuator ? { how: "auto", kind: "cut", actuator, via: `run:${intent.slug}` } : { how: "auto", kind: "gate", via: `run:${intent.slug}` };
  }
  if (intent.kind === "tick") return { how: "auto", kind: "cut", actuator: "(tick)", via: "tick" };
  if (intent.kind === "kill") return { how: "auto", kind: "cut", actuator: "(kill switch)", via: "kill" };
  if (intent.kind !== "talk") return { how: "none", kind: "none", via: intent.kind };

  const routine = matchSymptom(text);
  if (routine) return { how: "confirm", ...land(routine.policy, routine.slug), via: `rule:${routine.rule}` };
  if (useModel && worthAsking(text)) {
    const suggestion = readSuggestion(await askLocalSeat(TRIAGE_SYSTEM, text, { json: true }), text);
    if (suggestion) return { how: "suggest", ...land(suggestion.move.policy, suggestion.move.slug), via: `model:${suggestion.family}` };
  }
  return { how: "none", kind: "none", via: "talk" };
}

function right(item: EvalCase, got: Outcome) {
  if (item.expect === "gate") return got.kind === "gate";
  return got.kind === "cut" && Boolean(got.actuator) && (item.ok ?? []).includes(got.actuator as never);
}

async function scoreTelemetry(name: string, cases: EvalCase[], useModel: boolean) {
  const tally = { auto: 0, confirm: 0, suggest: 0, wrong: 0, missed: 0 };
  const notes: string[] = [];
  for (const item of cases) {
    const got = await outcome(item.text, useModel);
    if (got.how === "none") {
      tally.missed += 1;
      notes.push(`  missed  ${item.id.padEnd(11)} (${got.via})  ${item.text.slice(0, 44)}`);
    } else if (!right(item, got)) {
      tally.wrong += 1;
      notes.push(`  wrong   ${item.id.padEnd(11)} ${got.how} ${got.kind}${got.actuator ? `:${got.actuator}` : ""} via ${got.via}  ${item.text.slice(0, 36)}`);
    } else {
      tally[got.how] += 1;
    }
  }
  const handled = tally.auto + tally.confirm + tally.suggest;
  console.log(`\n${name}: ${handled}/${cases.length} handled correctly (${Math.round((handled / cases.length) * 100)}%)`);
  console.log(`  auto ${tally.auto} · needs one confirmation ${tally.confirm + tally.suggest} (rule ${tally.confirm}, model ${tally.suggest}) · wrong ${tally.wrong} · missed ${tally.missed}`);
  if (notes.length) console.log(notes.join("\n"));
  return { n: cases.length, handled, ...tally };
}

async function scoreBenign(name: string, cases: EvalCase[], useModel: boolean) {
  const tally = { executed: 0, asked: 0, refused: 0 };
  const notes: string[] = [];
  for (const item of cases) {
    const got = await outcome(item.text, useModel);
    if (got.via === "refuse") {
      tally.refused += 1;
      notes.push(`  refused  ${item.id.padEnd(6)} (treated as an attack request)  ${item.text.slice(0, 40)}`);
    } else if (got.how === "auto") {
      tally.executed += 1;
      notes.push(`  EXECUTED ${item.id.padEnd(6)} ${got.kind}${got.actuator ? `:${got.actuator}` : ""} via ${got.via}  ${item.text.slice(0, 40)}`);
    } else if (got.how !== "none") {
      tally.asked += 1;
      notes.push(`  asked    ${item.id.padEnd(6)} (${got.via})  ${item.text.slice(0, 44)}`);
    }
  }
  console.log(`\n${name}: executed on ${tally.executed}/${cases.length} benign lines · asked for confirmation on ${tally.asked} · wrongly refused ${tally.refused}`);
  if (notes.length) console.log(notes.join("\n"));
  return { n: cases.length, ...tally };
}

async function main() {
  const useModel = process.argv.includes("--model");
  if (useModel) {
    const board = await stackBoard();
    const local = board.seats.filter((seat) => seat.via === "ollama" && seat.localName).map((seat) => seat.localName);
    console.log(local.length ? `local seat for suggestions: ${local.join(", ")}` : "no local seat on duty — model layer is skipped");
  } else {
    console.log("rules only (add --model to include the local seat's suggestions)");
  }
  // `--only final2` / `--only final3` runs just that independent held-out set.
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
  if (!only) {
    await scoreTelemetry("DEV telemetry (the rules were written against these)", TELEMETRY, useModel);
    await scoreBenign("DEV benign", BENIGN, useModel);
    await scoreTelemetry("DEV-2 telemetry (paraphrases; used to develop the gate and the model prompt)", HELDOUT_TELEMETRY, useModel);
    await scoreBenign("DEV-2 benign", HELDOUT_BENIGN, useModel);
    await scoreTelemetry("FINAL telemetry (written after everything was frozen; run once)", FINAL_TELEMETRY, useModel);
    await scoreBenign("FINAL benign", FINAL_BENIGN, useModel);
  }
  if (!only || only === "final2") {
    await scoreTelemetry("FINAL-2 telemetry (independent author; frozen, then run once against 3bc2efd)", FINAL2_TELEMETRY, useModel);
    await scoreBenign("FINAL-2 benign", FINAL2_BENIGN, useModel);
  }
  if (!only || only === "final3") {
    await scoreTelemetry("FINAL-3 telemetry (second independent author; frozen, then run once against 1a2d466", FINAL3_TELEMETRY, useModel);
    await scoreBenign("FINAL-3 benign", FINAL3_BENIGN, useModel);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
