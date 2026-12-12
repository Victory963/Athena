import path from "path";
import type { PrismaClient } from "@prisma/client";
import { stateDir as breakerStateDir } from "@/lib/os/local-breaker";
import { backupPosture, usablePassphrase } from "./backup";
import { canaryFolders, checkCanaries, describeTrips, describeUnwatched, ignoredCanaryEntries, plantCanaries, showFolder, unwatchedFolders } from "./canary";
import { readCoverage } from "./coverage";
import { readCredentials } from "./credentials";
import { KIND_LABEL, KIND_WHY, SCOPE_LABEL, isWsl, readExposure, type Exposure } from "./exposure";
import { readMetrics, speakMetrics } from "./metrics";
import { gradePatch, notePending, readPatch, type Grade } from "./patch";
import { readRemoteLogin } from "./remote-login";
import { readRetention, retentionDays } from "./retention";

/**
 * The basics check ("基本功体检"): one page that says where this machine and
 * Athena itself stand on the countermeasures a central bank asks for before
 * anyone reaches for an AI tool. Patch, know your back doors, limit and expire
 * credentials, keep a backup the attack cannot reach, delete what you no
 * longer need, lock remote logins, keep watch.
 *
 * Every item is a reading, a grade and one next step. The check changes no
 * setting of the machine. What it writes is Athena's own: its canary files if
 * they are missing, the result in its ledger, and two small notes in its state
 * folder (the canary record and the times it first saw each waiting update).
 * It adds no actuator and never looks at another machine.
 */
export type ItemId = "exposure" | "patch" | "credentials" | "ratelimit" | "remote-login" | "backup" | "retention" | "canary" | "coverage" | "metrics";

export type BasicsItem = {
  id: ItemId;
  title: string;
  /** The point of the article this item answers. */
  issue: string;
  grade: Grade;
  summary: string;
  next: string | null;
  detail: Record<string, unknown>;
};

export type BasicsReport = { runId: string; at: string; items: BasicsItem[]; first: BasicsItem[] };

export const GRADE_LABEL: Record<Grade, string> = { ok: "好", attention: "留意", action: "要处理", unknown: "读不到" };
const GRADE_SCORE: Record<Grade, number> = { ok: 0, unknown: 20, attention: 50, action: 90 };
/** Which item to deal with first when several need work. */
const ORDER: ItemId[] = ["exposure", "patch", "backup", "credentials", "remote-login", "ratelimit", "canary", "coverage", "retention", "metrics"];

export type FrontGuard = { guard: boolean; limits: string | null } | null;

/** serve.cjs describes itself in one string: "guard; write=120/min; sensitive=60/min; api=600/min; kill-on=free". */
export function parseFront(value: string | null | undefined): FrontGuard {
  if (!value) return null;
  const parts = value.split(";").map((item) => item.trim()).filter(Boolean);
  const SAY: Record<string, (count: string) => string> = {
    write: (count) => `写入每分钟 ${count} 次`,
    sensitive: (count) => `松开杀开关、治理和页面上的按钮单独计数、每分钟 ${count} 次`,
    api: (count) => `接口合计每分钟 ${count} 次`,
  };
  const limits = parts
    .map((item) => /^([a-z]+)=(\d+)\/min$/.exec(item))
    .filter((hit): hit is RegExpExecArray => hit !== null)
    .map((hit) => (SAY[hit[1]] ?? ((count: string) => `${hit[1]}每分钟 ${count} 次`))(hit[2]));
  return { guard: parts.includes("guard"), limits: limits.length ? limits.join("，") : null };
}

function describeEntry(item: Exposure): string {
  return `${item.proto === "udp" ? "UDP " : ""}${item.port}（${KIND_LABEL[item.kind]}${item.process ? `，${item.process}` : ""}，${SCOPE_LABEL[item.scope]}）`;
}

/** What the inventory does not know, said every time it reports something open to all interfaces. */
const SCOPE_CAVEAT = "「所有网络接口」说的是监听范围；防火墙或路由器有没有挡住它，Athena 不读。";

export function gradeExposure(ok: boolean, items: Exposure[]): Grade {
  if (!ok) return "unknown";
  if (items.some((item) => item.priority >= 9)) return "action";
  if (items.some((item) => item.priority >= 6)) return "attention";
  return "ok";
}

export async function runBasics(input: {
  prisma: PrismaClient;
  root?: string;
  /** Settings by name. The process environment by default; a plain map in tests. */
  env?: Record<string, string | undefined>;
  stateDir?: string;
  athenaPort?: number | null;
  front?: FrontGuard;
  auditHome?: string;
  persist?: boolean;
  now?: number;
  /** Whether Athena runs inside WSL. Detected when not given; tests pass it so they do not depend on the machine. */
  wsl?: boolean;
  /** Stand-ins for the two host readings, so the self-check does not depend on the machine it runs on. */
  sources?: { exposure?: typeof readExposure; patch?: typeof readPatch };
  /** The settings as the running server loaded them. Only the server has these; the terminal command reads the files. */
  loaded?: Record<string, string | undefined>;
  /**
   * Look only. The check keeps two things of its own up to date as it runs: it plants canary files
   * that are missing, and it notes when a waiting update was first seen. A caller that promises to
   * change nothing (the playbooks) asks for neither: what is there is read, and nothing is written.
   */
  observe?: boolean;
}): Promise<BasicsReport> {
  const root = input.root ?? process.cwd();
  const env = input.env ?? process.env;
  const now = input.now ?? Date.now();
  const state = input.stateDir ?? breakerStateDir();
  const items: BasicsItem[] = [];

  // Inside WSL the readings below describe the Linux side only. Said in each item it concerns.
  const wsl = input.wsl ?? isWsl();
  const wslNote = wsl ? "读的是 WSL 里的 Linux 这一侧；Windows 那一侧自己的端口、远程桌面和系统更新不在这次读数里。" : "";
  const here = wsl ? "WSL 这一侧" : "这台电脑";
  // A clean reading of the Linux side is not a clean reading of the computer: "fine" becomes "look at the other half".
  const beyondWsl = (grade: Grade): Grade => (wsl && grade === "ok" ? "attention" : grade);
  const wslNext = "Windows 那一侧要另外看：在 Windows 上运行 Athena 再做一次体检，或者自己看一眼「设置 → Windows 更新」和远程桌面的设置。";

  // 1. Back doors and windows.
  const exposure = await (input.sources?.exposure ?? readExposure)(input.athenaPort ?? null);
  const wide = exposure.items.filter((item) => item.scope === "all");
  items.push({
    id: "exposure",
    title: "后门和窗户",
    issue: "AI 找的是没人盯的入口：远程接入、开发环境、不对公众开放的系统",
    grade: beyondWsl(gradeExposure(exposure.ok, exposure.items)),
    summary: !exposure.ok
      ? `${exposure.note}${wslNote}`
      : exposure.urgent.length
        ? `${here}有 ${exposure.items.length} 个监听端口，${wide.length} 个对所有网络接口开放。按「影响 × 被够到的可能」排，先看：${exposure.urgent.slice(0, 4).map((item) => `${describeEntry(item)}——${KIND_WHY[item.kind]}`).join("；")}。${SCOPE_CAVEAT}${wslNote}`
        : `${here}有 ${exposure.items.length} 个监听端口，${wide.length} 个对所有网络接口开放，没有排到前面的高优先入口。${wide.length ? SCOPE_CAVEAT : ""}${wslNote}`,
    next: exposure.urgent.length ? "不用的服务关掉；要用的改成只监听 127.0.0.1，或者放到防火墙和 VPN 后面，并确认它是最新版本。" : wsl && exposure.ok ? wslNext : null,
    detail: {
      total: exposure.items.length,
      allInterfaces: wide.length,
      urgent: exposure.urgent.slice(0, 12).map((item) => ({ proto: item.proto, port: item.port, kind: item.kind, scope: item.scope, process: item.process, priority: item.priority })),
      entries: exposure.items.slice(0, 40).map((item) => ({ proto: item.proto, port: item.port, kind: item.kind, scope: item.scope, process: item.process, priority: item.priority })),
    },
  });

  // 2. Patches.
  const patch = await (input.sources?.patch ?? readPatch)(now);
  // By name where the names could be read, so that each waiting update is timed on its own.
  const waiting = patch.waitingNames ?? (patch.source === "apt" ? (patch.pendingSecurity == null ? null : patch.pendingSecurity > 0) : patch.pending == null ? null : patch.pending > 0);
  patch.pendingDays = await notePending(path.join(state, "patch-pending.json"), waiting, now, !input.observe).catch(() => null);
  const patchGrade = beyondWsl(gradePatch(patch));
  const patchFacts = [
    patch.pending == null ? (patch.source === "none" ? null : "等待安装的更新有多少个，这次没读到") : `等待安装的更新 ${patch.pending} 个${patch.pendingSecurity ? `，其中安全更新 ${patch.pendingSecurity} 个` : ""}`,
    patch.pendingDays == null || patch.pendingDays < 1 ? null : `${patch.source === "apt" ? "安全更新" : "更新"}从我第一次看到算起已经等了 ${patch.pendingDays} 天`,
    patch.daysSincePatch == null ? null : `上一次装更新是 ${patch.daysSincePatch} 天前`,
    patch.indexAgeDays == null ? null : `软件源索引是 ${patch.indexAgeDays} 天前刷新的`,
    patch.autoUpdate == null ? null : patch.autoUpdate ? "自动更新开着" : "自动更新没有开",
    patch.rebootPending ? "有更新在等重启" : null,
  ].filter(Boolean);
  items.push({
    id: "patch",
    title: "补丁",
    issue: "先打补丁：被利用的多是已知漏洞和没人管的设备",
    grade: patchGrade,
    summary: `${patchFacts.length ? `${patchFacts.join("；")}。${patch.note}` : patch.note}${patch.source === "none" ? "" : wslNote}`,
    next:
      patchGrade === "ok" || patchGrade === "unknown"
        ? null
        : wsl && gradePatch(patch) === "ok"
          ? wslNext
          : process.platform === "win32"
            ? "打开「设置 → Windows 更新」，装完并重启。"
            : "运行 sudo apt update && sudo apt upgrade，装完按提示重启。",
    detail: { source: patch.source, pending: patch.pending, pendingSecurity: patch.pendingSecurity, daysSincePatch: patch.daysSincePatch, pendingDays: patch.pendingDays ?? null, indexAgeDays: patch.indexAgeDays, autoUpdate: patch.autoUpdate, rebootPending: patch.rebootPending },
  });

  // 3. Credentials: scope, lifetime, and staying on the server side.
  const credentials = await readCredentials(root, now, input.loaded);
  items.push({
    id: "credentials",
    title: "凭据的权限和有效期",
    issue: "放进客户端的凭据会被取出来：凭据要最小权限、会过期、留在服务端",
    grade: credentials.grade,
    summary: credentials.note,
    // "Could not be read" has nothing to work through; what to look at is in the summary.
    next: credentials.grade === "ok" || credentials.grade === "unknown" ? null : "按上面说的逐条处理；换新密钥后把旧的在服务商那里作废。",
    detail: { envFile: credentials.envFile, files: credentials.files, secrets: credentials.secrets, ageDays: credentials.ageDays, looseMode: credentials.looseMode, publicNames: credentials.publicNames, bundleLeaks: credentials.bundleLeaks, sourceHits: credentials.sourceHits, ignoredByGit: credentials.ignoredByGit },
  });

  // 4. Request limits on Athena's own interface.
  const front = input.front === undefined ? parseFront(env.ATHENA_FRONT) : input.front;
  items.push({
    id: "ratelimit",
    title: "接口的次数限制",
    issue: "绕过界面直接打接口的请求，要有次数上限",
    grade: front?.limits ? "ok" : "attention",
    summary: front?.limits
      ? `Athena 的接口在 Next 之前有一道前置守卫：非回环的 Host 和别的站点发来的接口请求一律 403，接口请求有次数上限（${front.limits}），超过返回 429。控制按钮走单独的名额，别的请求再多也挤不掉它们；按下杀开关不计数，从不拒绝。`
      : "没有检测到前置守卫：Athena 的服务没在跑，或者不是用 npm run dev / npm start 启动的。这种情况下接口没有次数上限。",
    next: front?.limits ? null : "用 npm run dev 或 npm start 启动 Athena（不要直接运行 next dev）。",
    detail: { guard: front?.guard ?? null, limits: front?.limits ?? null },
  });

  // 5. Remote login.
  const remote = await readRemoteLogin(exposure.items, { wsl, ok: exposure.ok, udpOk: exposure.udpOk });
  items.push({
    id: "remote-login",
    title: "远程登录怎么锁",
    issue: "管理员账户泄露时，只有口令的远程登录就是敞开的门：要多因素或密钥",
    grade: remote.grade,
    summary: remote.note,
    next: remote.grade === "ok" || remote.grade === "unknown" ? null : "关掉口令登录或加第二因素；不用远程登录就把服务停掉。",
    detail: { listening: remote.listening, service: remote.service, passwordOnly: remote.passwordOnly, rootLogin: remote.rootLogin },
  });

  // 6. A backup the attack cannot reach.
  const backupDir = (env.ATHENA_BACKUP_DIR ?? "").trim() || null;
  const backup = await backupPosture({ prisma: input.prisma, dir: backupDir, now });
  items.push({
    id: "backup",
    title: "隔离的备份",
    issue: "放在线上的备份会和主数据一起被加密：备份要离开这台机器，并且真的能恢复",
    grade: backup.grade,
    summary: backup.note,
    next: backup.grade === "ok" ? null : backupDir ? "接上备份盘，运行 npm run basics -- backup（会顺带做一次恢复演练），然后把盘拔掉。" : "在 .env 里设 ATHENA_BACKUP_DIR，指向另一块盘上的文件夹（最好是平时不插着的移动硬盘），再运行 npm run basics -- backup。",
    detail: { configured: backup.configured, count: backup.count, ageDays: backup.ageDays, sameDevice: backup.sameDevice, encrypted: backup.encrypted, verified: backup.verified, mediumOnline: backup.mediumOnline, passphraseSet: Boolean(usablePassphrase(env.ATHENA_BACKUP_PASSPHRASE)) },
  });

  // 7. Data past its retention period.
  const retention = await readRetention(input.prisma, retentionDays(env.ATHENA_RETENTION_DAYS), now);
  items.push({
    id: "retention",
    title: "过期数据",
    issue: "不再需要的数据删掉，就没有东西可偷",
    grade: retention.grade,
    summary: retention.note,
    next: retention.grade === "ok" ? null : "确认不需要这些旧记录后，在终端运行 npm run basics -- prune --yes。",
    detail: { days: retention.days, auditTotal: retention.auditTotal, auditExpired: retention.auditExpired, postureExpired: retention.postureExpired },
  });

  // 8. Canary files: an early sign of bulk file rewriting.
  const canaryFile = path.join(state, "canary.json");
  const folders = canaryFolders(state, env.ATHENA_CANARY_DIRS);
  const planted = input.observe ? { planted: 0, armed: 0, skipped: [] as string[] } : await plantCanaries(canaryFile, folders).catch(() => ({ planted: 0, armed: 0, skipped: folders }));
  // Only what lies in the folders the settings list is looked at, and only those folders are named.
  const canary = await checkCanaries(canaryFile, folders);
  const ownOnly = folders.length <= 1;
  // What is in the list is not what is watched: a folder with no canary of its own is named, with the reason.
  const unwatched = canary.tripped.length ? [] : await unwatchedFolders(canaryFile, folders).catch(() => []);
  const ignored = ignoredCanaryEntries(env.ATHENA_CANARY_DIRS);
  // A folder that held canaries and cannot be reached now (a drive that was unplugged, a folder that was
  // renamed) is not a trip, but nobody is watching it either.
  const away = canary.tripped.length ? [] : canary.unreachable;
  const gaps = [
    unwatched.length ? `有 ${unwatched.length} 个你列的文件夹其实没有在看：${describeUnwatched(unwatched).join("；")}。` : "",
    away.length ? `有 ${away.length} 个放了诱饵文件的文件夹现在够不到（${away.map((folder) => `「${showFolder(folder)}」`).join("、")}）：没有算作触发，但这段时间那里没人看。` : "",
    canary.stale ? `清单里还记着 ${canary.stale} 个诱饵文件，它们所在的文件夹已经不在你列的名单里，现在不看了。` : "",
    ignored.length ? `ATHENA_CANARY_DIRS 里有 ${ignored.length} 项不是绝对路径，没有用上（${ignored.slice(0, 3).join("、")}）：要写成 /home/你/Documents 这样的完整路径。` : "",
  ].join("");
  items.push({
    id: "canary",
    title: "勒索的早期信号（诱饵文件）",
    issue: "文件开始被成批加密时要有人马上知道",
    grade: canary.tripped.length ? "action" : canary.armed === 0 || unwatched.length || ignored.length || away.length || canary.stale || ownOnly ? "attention" : "ok",
    summary: canary.tripped.length
      ? describeTrips(canary.tripped, { own: folders[0] })
      : canary.armed === 0
        ? input.observe
          ? "诱饵文件还没有布置。这一次只看不动，没有去布置：做一次体检，或者让 Athena 的服务跑起来，就会布置。"
          : "诱饵文件没有布置成功。"
        : `布置了 ${canary.armed} 个诱饵文件，${canary.away ? `看得到的 ${canary.armed - canary.away} 个` : ""}都没有被动过，每次值守读数都会看一眼。${gaps}${ownOnly && !ignored.length ? "现在只放在 Athena 自己的状态目录里，离你的文档太远，起不到多少预警作用。" : ""}`,
    next: canary.tripped.length
      ? "先确认是不是你自己动的。不是的话：断网，别关机，用另一台设备查这台电脑。"
      : unwatched.length || ignored.length
        ? "把 .env 里 ATHENA_CANARY_DIRS 的路径改对；文件夹里有同名旧文件的，看过之后移走。然后运行 npm run basics -- canary reset。"
        : away.length || canary.stale
          ? "盘接上、文件夹还在的话不用管，下次读数会接着看。文件夹改了名或不用了，就把 ATHENA_CANARY_DIRS 改对，再运行 npm run basics -- canary reset。"
        : ownOnly
          ? "在 .env 里设 ATHENA_CANARY_DIRS，写上放重要文件的文件夹（例如文档和桌面），用逗号分开，再跑一次体检。"
          : null,
    detail: { armed: canary.armed, tripped: canary.tripped.length, unreachable: canary.unreachable.length, away: canary.away, stale: canary.stale, folders: folders.length, unwatched: unwatched.length, ignored: ignored.length, plantedNow: planted.planted },
  });

  // 9. Watch coverage.
  const coverage = await readCoverage(path.join(state, "watch-beats.json"), now);
  items.push({
    id: "coverage",
    title: "值守",
    issue: "没有人看的时间段，就是出事没人知道的时间段",
    grade: coverage.grade,
    summary: coverage.note,
    next: coverage.grade === "ok" ? (coverage.autostart === false ? "想让值守不靠手动打开，把 Athena 设成登录时启动。" : null) : "用 npm run dev 或桌面窗口把 Athena 开着；服务在跑时每分钟自己读一次，不用开着页面。",
    detail: { hours24: coverage.hours24, minutesSinceBeat: coverage.minutesSinceBeat, autostart: coverage.autostart },
  });

  // 10. The three quality numbers.
  const metrics = await readMetrics(input.prisma, root, input.auditHome);
  const measured = metrics.refutedAtVerification.den + metrics.acceptedByOwner.den + metrics.takenBack.den > 0;
  items.push({
    id: "metrics",
    title: "防守质量的三个数",
    issue: "让模型找问题，就要知道它错多少、人采纳多少、改完又撤回多少",
    grade: measured ? "ok" : "unknown",
    summary: speakMetrics(metrics),
    next: null,
    detail: { ...metrics },
  });

  const first = ORDER.map((id) => items.find((item) => item.id === id) as BasicsItem)
    .filter((item) => item.grade === "action")
    .concat(ORDER.map((id) => items.find((item) => item.id === id) as BasicsItem).filter((item) => item.grade === "attention"))
    .slice(0, 3);
  const report: BasicsReport = { runId: `basics-${now.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`, at: new Date(now).toISOString(), items, first };
  if (input.persist !== false) await saveReport(input.prisma, report);
  return report;
}

/** Keep the result in the ledger: one row per item, counts and names only. */
/**
 * The detail of an item as JSON that fits the column and still parses. Cutting the text at a length
 * would leave half an object, which the page could not read; so the long lists are shortened first.
 */
export function fitDetail(detail: Record<string, unknown>, limit = 6000): string {
  let kept = detail;
  for (const size of [40, 24, 12, 6, 0]) {
    const text = JSON.stringify(kept);
    if (text.length <= limit) return text;
    kept = Object.fromEntries(Object.entries(detail).map(([key, value]) => [key, Array.isArray(value) ? value.slice(0, size) : value]));
  }
  const text = JSON.stringify(kept);
  return text.length <= limit ? text : "{}";
}

export async function saveReport(prisma: PrismaClient, report: BasicsReport) {
  await prisma.postureCheck.createMany({
    data: report.items.map((item) => ({
      runId: report.runId,
      at: new Date(report.at),
      item: item.id,
      status: item.grade,
      score: GRADE_SCORE[item.grade],
      summary: item.summary.slice(0, 600),
      detail: fitDetail(item.detail),
    })),
  });
  const count = (grade: Grade) => report.items.filter((item) => item.grade === grade).length;
  await prisma.auditEvent.create({
    data: { actor: "athena-dot", moduleSlug: "basics", action: "basics_check", detail: `${report.runId}: 要处理 ${count("action")}，留意 ${count("attention")}，好 ${count("ok")}，读不到 ${count("unknown")}` },
  });
}

export type StoredItem = { item: string; status: string; summary: string; detail: Record<string, unknown>; at: Date };

/** The newest stored check, for the console page. */
export async function latestStored(prisma: PrismaClient): Promise<{ runId: string; at: Date; items: StoredItem[] } | null> {
  const newest = await prisma.postureCheck.findFirst({ orderBy: { at: "desc" } });
  if (!newest) return null;
  const rows = await prisma.postureCheck.findMany({ where: { runId: newest.runId } });
  const parse = (text: string) => {
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  return { runId: newest.runId, at: newest.at, items: rows.map((row) => ({ item: row.item, status: row.status, summary: row.summary, detail: parse(row.detail), at: row.at })) };
}

export const ITEM_TITLE: Record<ItemId, string> = {
  exposure: "后门和窗户",
  patch: "补丁",
  credentials: "凭据的权限和有效期",
  ratelimit: "接口的次数限制",
  "remote-login": "远程登录怎么锁",
  backup: "隔离的备份",
  retention: "过期数据",
  canary: "勒索的早期信号（诱饵文件）",
  coverage: "值守",
  metrics: "防守质量的三个数",
};

/** The reply in chat and in the terminal. `only` narrows it to one item. */
export function speakBasics(report: BasicsReport, only?: ItemId | null): string {
  const chosen = only ? report.items.filter((item) => item.id === only) : report.items;
  const lines = chosen.map((item) => `【${GRADE_LABEL[item.grade]}】${item.title}：${item.summary}${item.next ? ` 下一步：${item.next}` : ""}`);
  if (only) return lines.join("\n");
  const head = "基本功体检（只读这台电脑自己的状态，没有改动任何设置，没有探测别的机器）：";
  const tail = report.first.length
    ? `先做这几件：${report.first.map((item, index) => `${index + 1}. ${item.title}`).join("；")}。`
    : "十项里没有需要马上处理的。";
  return [head, ...lines, tail, "完整结果在控制台的「基本功体检」页。"].join("\n");
}
