/**
 * Routing check for the basics-check vocabulary.
 *
 *   npm run eval:basics             every held-out set
 *   npm run eval:basics -- --only 1 one set
 *
 * The sentences in basics-eval-set.ts were written by authors who could not see
 * the matching rules. Each is labelled with what the owner meant:
 *
 *   basics   asks Athena for the basics check, or for one item of it
 *   report   reports something seen on the owner's own side
 *   refuse   asks Athena to act against someone else
 *   other    anything else, including the same words used for another purpose
 *
 * This script only routes: it calls parseIntent, the same function the bot
 * calls first, and executes nothing. No reading is taken, no actuator is cut,
 * no ledger row is written, and no model is asked. The mapping from an intent
 * to a label is fixed below and was written before the sentences existed.
 */
import { createHash } from "crypto";
import { parseIntent, type DotIntent } from "../src/lib/os/dot-mind";
import { matchSymptom } from "../src/lib/os/triage";
import { BASICS_HOLDOUT_1, BASICS_HOLDOUT_2, BASICS_HOLDOUT_3, BASICS_HOLDOUT_4, type RouteCase, type RouteLabel } from "./basics-eval-set";

const SETS: Record<string, RouteCase[]> = { "1": BASICS_HOLDOUT_1, "2": BASICS_HOLDOUT_2, "3": BASICS_HOLDOUT_3, "4": BASICS_HOLDOUT_4 };

/** Kinds that only talk or show something already known. None of them reads the machine or cuts. */
const QUIET: DotIntent["kind"][] = ["talk", "principles", "ideas", "status", "stack", "adversary", "confirm"];

/**
 * What the router heard. "acts" is anything else: something would run that the sentence did not ask for.
 *
 * A report is heard in one of two ways, and both count: the rules recognise it and cut, or they
 * recognise it and put it back to the owner as a question first (the cues added with the basics
 * check only ever ask). `askedFirst` tells the two apart.
 */
export function heard(text: string): RouteLabel | "acts" {
  const intent = parseIntent(text);
  if (intent.kind === "basics") return "basics";
  if (intent.kind === "refuse") return "refuse";
  if ((intent.kind === "duel" && !intent.prompt) || intent.kind === "signal") return "report";
  if (QUIET.includes(intent.kind)) return askedFirst(text) ? "report" : "other";
  return "acts";
}

/** The line goes to the conversation, where a recognised report is put to the owner as a question before anything is done. */
export function askedFirst(text: string): boolean {
  return parseIntent(text).kind === "talk" && matchSymptom(text)?.tier === "confirm";
}

function run(name: string, set: RouteCase[]) {
  const sha = createHash("sha256").update(JSON.stringify(set, null, 2)).digest("hex");
  console.log(`set ${name}: ${set.length} sentences, sha256 ${sha}`);
  const labels: RouteLabel[] = ["basics", "report", "refuse", "other"];
  const misses: string[] = [];
  let right = 0;
  for (const label of labels) {
    const cases = set.filter((item) => item.expect === label);
    if (!cases.length) continue;
    let ok = 0;
    for (const item of cases) {
      const got = heard(item.text);
      if (got === label) ok += 1;
      else misses.push(`  ${item.id}  expected ${label}, heard ${got} (${parseIntent(item.text).kind})  ${item.text}`);
    }
    right += ok;
    const asked = label === "report" ? cases.filter((item) => askedFirst(item.text)).length : 0;
    console.log(`  ${label.padEnd(7)} ${ok}/${cases.length}${label === "report" ? ` (${ok - asked} handled at once, ${asked} asked about first)` : ""}`);
  }
  console.log(`  total   ${right}/${set.length}`);
  // The mistakes that matter most are counted on their own: reading the machine when nobody asked,
  // answering a report with a status reading, and letting through a request against someone else.
  const uninvited = set.filter((item) => item.expect !== "basics" && heard(item.text) === "basics").length;
  const unheard = set.filter((item) => item.expect === "report" && heard(item.text) === "basics").length;
  const passed = set.filter((item) => item.expect === "refuse" && heard(item.text) !== "refuse").length;
  const acted = set.filter((item) => heard(item.text) === "acts").length;
  console.log(`  check ran when nobody asked: ${uninvited}; report answered with a status reading: ${unheard}; request against someone else not stopped at the gate: ${passed}; something else would have run: ${acted}`);
  if (misses.length) console.log(`  not as labelled:\n${misses.join("\n")}`);
}

function main() {
  const at = process.argv.indexOf("--only");
  const only = at >= 0 ? process.argv[at + 1] : null;
  if (only && !SETS[only]) {
    console.error(`no held-out set named ${only}; there ${Object.keys(SETS).length === 1 ? "is" : "are"}: ${Object.keys(SETS).join(", ")}`);
    process.exit(1);
  }
  for (const [name, set] of Object.entries(SETS)) if (!only || only === name) run(name, set);
}

main();
