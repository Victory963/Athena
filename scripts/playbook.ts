/**
 * Playbooks from the terminal. Same code as the page and the interface.
 *
 *   npm run playbook -- protect report.txt      one threat report in: what the attacker did, am I exposed,
 *                                               can I detect it, what do I fix first
 *   npm run playbook -- extract report.txt      read the report only; this machine is not read
 *   npm run playbook -- detect report.txt       read the report and draft detections
 *   npm run playbook -- paths                   no report: what a taken-over listener could reach
 *   npm run playbook -- posture                 no report: this machine's weak points in order
 *   npm run playbook -- investigate [id]        no report: the watch's latest finding (or the one with this
 *                                               audit id) in its context; reads Athena's own ledger only
 *   npm run playbook -- sessions                the runs so far
 *   npm run playbook -- show <id> [station]     the reports of one run
 *
 *   "-" in place of the file reads the report from standard input.
 *   --title "…"   what to call the report        --out <folder>   also write the reports as Markdown files
 *   --dry         write nothing to the ledger
 *
 * The report is a text file you saved or pasted. Nothing is fetched from the network: Athena does not
 * follow addresses, and an address in a report is not one to visit. The one request this command
 * makes is to Athena's own port on this machine, to ask whether the front guard is running. Every station only reads; the
 * drafts of detections are left as one pending proposal for you, and nothing is switched on.
 */
import { mkdir, open, writeFile } from "fs/promises";
import http from "http";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { parseFront, type FrontGuard } from "../src/lib/os/basics";
import { PLAYBOOKS, STATION_LABEL, STATUS_LABEL, listSessions, loadSession, runPlaybook, sessionClock, speakGlance, type PlaybookName, type Station } from "../src/lib/os/playbook";
import { VERDICT_LABEL } from "../src/lib/os/playbook/posture";
import { REPORT_MAX_CHARS } from "../src/lib/os/playbook/threat-intel";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { launchConfig } = require("../electron/launch-config.cjs") as { launchConfig: () => { port: number } };

const root = path.join(__dirname, "..");
const MODES: Record<string, PlaybookName> = { protect: "protect-against-a-threat", extract: "extract-threat-intelligence", detect: "detect-emerging-threats", paths: "identify-attack-paths", posture: "plan-posture-remediation", investigate: "investigate-findings" };

function loadSettings() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadEnvConfig } = require("@next/env") as { loadEnvConfig: (dir: string, dev?: boolean, log?: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void }) => unknown };
    loadEnvConfig(root, process.env.NODE_ENV !== "production", { info: () => undefined, error: (...args) => console.error(...args) });
  } catch {
    // Next's loader is not there: the shell's own settings are used as they are.
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    // A report is text of a few thousand lines at most. Reading stops well before memory is a concern.
    if (size > REPORT_MAX_CHARS * 4) break;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The start of a file, as far as a report can be long. A file of any size can be named; only this much of it is read. */
async function readReport(file: string): Promise<string> {
  const handle = await open(file, "r");
  try {
    const size = (await handle.stat()).size;
    const buffer = Buffer.alloc(Math.min(REPORT_MAX_CHARS * 4 + 1, size));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

/**
 * Ask the running server, over loopback, what stands in front of it. Null when nothing answers.
 * The same single question `npm run basics` asks: from a terminal there is no other way to know
 * that the front guard and its limits are in place, and without it the check would say they are not.
 */
function probeFront(port: number): Promise<FrontGuard> {
  return new Promise((resolve) => {
    const request = http.get({ host: "127.0.0.1", port, path: "/api/status", timeout: 3000 }, (response) => {
      response.resume();
      const header = response.headers["x-athena-front"];
      resolve(parseFront(typeof header === "string" ? header : null));
    });
    request.on("error", () => resolve(null));
    request.on("timeout", () => {
      request.destroy();
      resolve(null);
    });
  });
}

function option(args: string[], name: string): string | null {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : null;
}

async function main() {
  const args = process.argv.slice(2);
  const [mode = "help", target] = args;
  if (mode === "help" || mode === "--help" || mode === "-h") {
    console.log("可用的剧本：");
    for (const playbook of PLAYBOOKS) console.log(`  ${Object.entries(MODES).find(([, name]) => name === playbook.name)?.[0].padEnd(8)} ${playbook.title}：${playbook.does}`);
    console.log("  sessions 看做过的会话；show <编号> [站名] 看一次会话的报告。\n例：npm run playbook -- protect 报告.txt");
    return;
  }
  loadSettings();
  const prisma = new PrismaClient();
  try {
    if (mode === "sessions") {
      const rows = await listSessions(prisma, 30);
      if (!rows.length) console.log("还没有做过剧本会话。");
      for (const row of rows) {
        const playbook = PLAYBOOKS.find((item) => item.name === row.playbook);
        console.log(`${row.id}  ${sessionClock(row.startedAt)}  ${STATUS_LABEL[row.status] ?? row.status}${row.verdict ? `  ${VERDICT_LABEL[row.verdict as keyof typeof VERDICT_LABEL] ?? row.verdict}` : ""}  ${playbook?.title ?? row.playbook}：${row.title}`);
      }
      return;
    }
    if (mode === "show") {
      const session = target ? await loadSession(prisma, target) : null;
      if (!session) {
        console.error("没有这个编号的会话。用 npm run playbook -- sessions 看编号。");
        process.exitCode = 1;
        return;
      }
      const only = args[2] && !args[2].startsWith("--") ? args[2] : null;
      console.log(speakGlance({ title: session.title, status: session.status as never, verdict: session.verdict as never, glance: JSON.parse(session.glance), playbook: session.playbook as PlaybookName }));
      for (const step of session.steps) {
        if (only && step.station !== only) continue;
        console.log(`\n──────── ${STATION_LABEL[step.station as Station] ?? step.station} ────────\n`);
        console.log(step.report);
      }
      return;
    }
    const name = MODES[mode];
    if (!name) {
      console.error(`不认识的用法：${mode}。运行 npm run playbook -- help 看用法。`);
      process.exitCode = 1;
      return;
    }
    const playbook = PLAYBOOKS.find((item) => item.name === name);
    let text = "";
    if (playbook?.needsReport) {
      if (!target || target.startsWith("--")) {
        console.error("这个剧本要一份威胁报告：给一个文本文件的路径，或者用 - 从标准输入读。");
        process.exitCode = 1;
        return;
      }
      if (/^https?:\/\//i.test(target)) {
        console.error("Athena 不去取网址。把文章存成文本文件，或者复制正文后用 - 粘贴进来。");
        process.exitCode = 1;
        return;
      }
      text = target === "-" ? await readStdin() : await readReport(path.resolve(target));
    } else if (name === "investigate-findings" && target && !target.startsWith("--")) {
      // The one argument this playbook takes: the id of a row of the audit ledger.
      text = target;
    }
    // The stations that read this machine use the basics check, which wants to know who is in front of Athena's port.
    const port = launchConfig().port;
    const front = playbook?.stations.some((station) => station === "recon" || station === "posture-prioritization") ? await probeFront(port) : null;
    const result = await runPlaybook({ prisma, name, text, title: option(args, "--title") ?? undefined, persist: !args.includes("--dry"), athenaPort: front ? port : null, front });
    console.log(speakGlance(result));
    if (result.id) console.log(`\n会话编号 ${result.id}。四份报告：npm run playbook -- show ${result.id}${result.proposalMade ? "\n起草的检测已经作为一条待决提案放进治理列表，等你看；没有一条被启用。" : ""}`);
    const out = option(args, "--out");
    if (out) {
      const dir = path.resolve(out);
      await mkdir(dir, { recursive: true });
      for (const step of result.steps) await writeFile(path.join(dir, `${step.station}.md`), `${step.report}\n`, "utf8");
      console.log(`报告已写到 ${dir}`);
    } else if (!result.id) {
      for (const step of result.steps) console.log(`\n──────── ${STATION_LABEL[step.station]} ────────\n\n${step.report}`);
    }
    if (result.status !== "completed") process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
