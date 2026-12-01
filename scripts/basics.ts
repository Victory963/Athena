/**
 * The basics check from the terminal. Same code as the chat intent.
 *
 *   npm run basics                      the whole check (reads this machine and changes none of its settings;
 *                                       it plants Athena's canary files if they are missing, writes the result
 *                                       to the ledger, and asks Athena's own port once who is in front of it)
 *   npm run basics -- item backup       one item: exposure, patch, credentials, ratelimit,
 *                                       remote-login, backup, retention, canary, coverage, metrics
 *   npm run basics -- backup            snapshot the ledger into ATHENA_BACKUP_DIR, then prove it restores
 *   npm run basics -- verify [file]     prove the newest (or the named) snapshot restores
 *   npm run basics -- prune             count what is past the retention period
 *   npm run basics -- prune --yes       delete it
 *   npm run basics -- canary            look at the canary files
 *   npm run basics -- canary reset      plant fresh canary files after you have looked at a trip
 *
 * Settings come from the shell and from the same files the server loads (.env.local over .env,
 * read by Next's own loader): ATHENA_BACKUP_DIR, ATHENA_BACKUP_PASSPHRASE, ATHENA_CANARY_DIRS,
 * ATHENA_RETENTION_DAYS.
 */
import { readFileSync } from "fs";
import http from "http";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { ITEM_TITLE, parseFront, runBasics, speakBasics, type FrontGuard, type ItemId } from "../src/lib/os/basics";
import { createBackup, newestSnapshot, noteVerification, usablePassphrase, verifyBackup } from "../src/lib/os/basics/backup";
import { canaryFolders, checkCanaries, describeTrips, describeUnwatched, ignoredCanaryEntries, loadCanaries, plantCanaries, resetCanaries, unwatchedFolders } from "../src/lib/os/basics/canary";
import { ENV_FILES, parseEnv } from "../src/lib/os/basics/credentials";
import { pruneExpired, readRetention, retentionDays } from "../src/lib/os/basics/retention";
import { stateDir } from "../src/lib/os/local-breaker";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { launchConfig } = require("../electron/launch-config.cjs") as { launchConfig: () => { port: number } };

const root = path.join(__dirname, "..");

/** The ATHENA_ settings one file holds, as written. Empty when the file is not there or cannot be read. */
function athenaSettings(name: string): Record<string, string> {
  try {
    return Object.fromEntries(Object.entries(parseEnv(readFileSync(path.join(root, name), "utf8"))).filter(([key]) => key.startsWith("ATHENA_")));
  } catch {
    return {};
  }
}

/**
 * The settings as the server holds them. The files are loaded by the loader Next itself uses, so
 * which files count, which one wins and the replacing of `$NAME` inside a value are the same here
 * and there: `ATHENA_BACKUP_DIR=$HOME/backups` names one folder for both. The shell wins over the
 * files, as it does for the server, so a one-off `ATHENA_BACKUP_DIR=… npm run basics -- backup`
 * works.
 *
 * The per-mode files (.env.development*, .env.production*) are loaded for one mode only. This
 * command runs in development mode unless NODE_ENV says production; a setting kept in the other
 * mode's file is seen by a server in that mode and not here, so it is named.
 */
function settings(): Record<string, string | undefined> {
  const production = process.env.NODE_ENV === "production";
  const otherMode = ENV_FILES.filter((name) => name.includes(production ? "development" : "production")).filter((name) => Object.keys(athenaSettings(name)).length);
  if (otherMode.length) {
    console.log(`注意：${otherMode.join("、")} 里有 ATHENA_ 开头的设置。那些文件只有${production ? "开发" : "生产"}模式的服务会读，这条命令现在读不到；想两边一致，把它们放进 .env 或 .env.local。`);
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadEnvConfig } = require("@next/env") as { loadEnvConfig: (dir: string, dev?: boolean, log?: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void }) => unknown };
    loadEnvConfig(root, !production, { info: () => undefined, error: (...args) => console.error(...args) });
    return { ...process.env };
  } catch {
    // Next's loader is not there (the command was copied out of the project). Read the two shared files
    // as written. A value with a `$` in it would differ from what the server holds, so it is not used.
    const fromFiles = { ...athenaSettings(".env"), ...athenaSettings(".env.local") };
    const unsure = Object.keys(fromFiles).filter((name) => fromFiles[name].includes("$") && process.env[name] === undefined);
    if (unsure.length) {
      console.log(`注意：${unsure.join("、")} 的值里有 $。服务会把它当成变量替换，这条命令现在做不到，所以没有用这${unsure.length === 1 ? "一项" : "几项"}设置；把值写成完整的内容再运行。`);
      for (const name of unsure) delete fromFiles[name];
    }
    return { ...fromFiles, ...process.env };
  }
}

/** Ask the running server, over loopback, what stands in front of it. Null when nothing answers. */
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

/** Folders the owner listed that are not watched, and list entries that were not usable: said every time, with the reason. */
async function reportGaps(file: string, folders: string[], listed: string | undefined) {
  const unwatched = await unwatchedFolders(file, folders);
  if (unwatched.length) console.log(`有 ${unwatched.length} 个你列的文件夹其实没有在看：\n${describeUnwatched(unwatched).map((line) => `  ${line}`).join("\n")}\n改好之后运行 npm run basics -- canary reset。`);
  const ignored = ignoredCanaryEntries(listed);
  if (ignored.length) console.log(`ATHENA_CANARY_DIRS 里有 ${ignored.length} 项不是绝对路径，没有用上：${ignored.join("、")}。要写成完整路径。`);
}

async function main() {
  const [mode = "check", arg, flag] = process.argv.slice(2);
  const env = settings();
  const prisma = new PrismaClient();
  const port = launchConfig().port;
  try {
    if (mode === "check" || mode === "item") {
      const only = mode === "item" ? (arg as ItemId) : null;
      if (only && !(only in ITEM_TITLE)) {
        console.log(`没有这一项。可选：${Object.keys(ITEM_TITLE).join("、")}`);
        process.exitCode = 1;
        return;
      }
      // A port is called "Athena's own" only when the server answering on it identified itself.
      const front = await probeFront(port);
      const report = await runBasics({ prisma, root, env, athenaPort: front ? port : null, front });
      console.log(speakBasics(report, only));
      return;
    }
    if (mode === "backup") {
      const dir = (env.ATHENA_BACKUP_DIR ?? "").trim();
      if (!dir) {
        console.log("还没有设备份位置。在 .env 里加一行 ATHENA_BACKUP_DIR=…，指向另一块盘上的文件夹（最好是平时不插着的移动硬盘），再运行一次。");
        process.exitCode = 1;
        return;
      }
      const passphrase = usablePassphrase(env.ATHENA_BACKUP_PASSPHRASE);
      const made = await createBackup({ prisma, dir, passphrase });
      if (!made.ok) {
        console.log(`没有备份成：${made.reason}`);
        process.exitCode = 1;
        return;
      }
      console.log(`已写入 ${made.manifest.file}（${made.manifest.bytes} 字节，${made.manifest.rows} 行，${made.manifest.encrypted ? "已加密" : "没有加密"}），sha256 ${made.manifest.sha256.slice(0, 16)}…`);
      if (made.removed) console.log(`清掉了 ${made.removed} 个更早的 Athena 快照文件（只保留最近 14 份）。`);
      const checked = await noteVerification(prisma, await verifyBackup(path.join(made.dir, made.manifest.file), passphrase));
      console.log(`恢复演练：${checked.ok ? "通过" : "没有通过"}。${checked.reason}`);
      console.log(made.sameDevice ? "注意：备份和账本在同一块盘上。盘坏了或被加密时两份会一起没。把 ATHENA_BACKUP_DIR 换到另一块盘。" : "备份在另一块盘上。备份完把它拔掉，这份备份才算离线。");
      if (!made.manifest.encrypted) console.log("这份备份没有加密，里面有你对 Athena 说过的话。想加密：在 .env 里设 ATHENA_BACKUP_PASSPHRASE（至少 12 个字符），并把口令另外记好。");
      if (!checked.ok) process.exitCode = 1;
      return;
    }
    if (mode === "verify") {
      const dir = (env.ATHENA_BACKUP_DIR ?? "").trim();
      const file = arg ?? (dir ? await newestSnapshot(dir) : null);
      if (!file) {
        console.log("没有找到快照。给出文件路径，或者先设 ATHENA_BACKUP_DIR 并备份一次。");
        process.exitCode = 1;
        return;
      }
      const checked = await noteVerification(prisma, await verifyBackup(file, usablePassphrase(env.ATHENA_BACKUP_PASSPHRASE)));
      console.log(`${path.basename(checked.file)}：${checked.ok ? "恢复演练通过" : checked.attempted ? "恢复演练没有通过" : "没法演练恢复"}。${checked.reason}`);
      if (!checked.ok) process.exitCode = 1;
      return;
    }
    if (mode === "prune") {
      const days = retentionDays(env.ATHENA_RETENTION_DAYS);
      const reading = await readRetention(prisma, days);
      if (arg !== "--yes" && flag !== "--yes") {
        console.log(reading.note);
        return;
      }
      const gone = await pruneExpired(prisma, days);
      console.log(`已删除超过 ${days} 天的记录：审计 ${gone.audit} 条，体检历史 ${gone.posture} 条。账本里记了一行。`);
      return;
    }
    if (mode === "canary") {
      const state = stateDir();
      const file = path.join(state, "canary.json");
      const folders = canaryFolders(state, env.ATHENA_CANARY_DIRS);
      if (arg === "reset") {
        const fresh = await resetCanaries(file, folders);
        const aside = fresh.kept.filter((item) => item.includes(".kept-"));
        const inPlace = fresh.kept.filter((item) => !item.includes(".kept-"));
        console.log(`重新布置了 ${fresh.planted} 个诱饵文件，现在共 ${fresh.armed} 个在看。`);
        if (aside.length) console.log(`Athena 自己的目录里有 ${aside.length} 个旧文件被改过或说不清来历，已改名挪到一边（名字里带 .kept-），没有删。`);
        if (inPlace.length) console.log(`有 ${inPlace.length} 个被改过的旧文件留在原处没有删，那是证据：\n${inPlace.map((item) => `  ${item}`).join("\n")}\n看完把它移走，再运行一次 npm run basics -- canary reset，那个位置会补上新的。`);
        await reportGaps(file, folders, env.ATHENA_CANARY_DIRS);
        return;
      }
      const planted = await plantCanaries(file, folders);
      // Only the folders in the list are looked at; what the record still holds for other folders is counted, not watched.
      const reading = await checkCanaries(file, folders);
      if (reading.tripped.length) {
        console.log(describeTrips(reading.tripped, { own: folders[0] }));
        process.exitCode = 2;
        return;
      }
      // A folder is watched when the record holds a canary in it and the folder can be reached now.
      const holding = new Set((await loadCanaries(file, folders)).items.map((item) => path.dirname(item.path)));
      const watched = [...holding].filter((folder) => !reading.unreachable.includes(folder)).length;
      console.log(`诱饵文件 ${reading.armed} 个，${reading.away ? `看得到的 ${reading.armed - reading.away} 个` : ""}都没有被动过${planted.planted ? `（这次新布置了 ${planted.planted} 个）` : ""}。看着的文件夹 ${watched} 个。${reading.unreachable.length ? `有 ${reading.unreachable.length} 个放了诱饵文件的文件夹现在够不到，这段时间那里没人看：${reading.unreachable.join("、")}。` : ""}`);
      if (reading.stale) console.log(`清单里还记着 ${reading.stale} 个诱饵文件，它们所在的文件夹已经不在 ATHENA_CANARY_DIRS 里，现在不看了。运行 npm run basics -- canary reset 会把这些记录清掉（没被动过的文件一并删除）。`);
      await reportGaps(file, folders, env.ATHENA_CANARY_DIRS);
      return;
    }
    console.log("用法：npm run basics -- [check | item <项> | backup | verify [文件] | prune [--yes] | canary [reset]]");
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
