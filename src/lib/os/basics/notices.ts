import { createHash, randomBytes } from "crypto";
import { readFile } from "fs/promises";
import { writeAtomic } from "./atomic";

/**
 * What the watch found, kept until a page has shown it.
 *
 * The server reads this machine once a minute with nobody looking, and the
 * page reads it every twenty seconds. A finding has to reach a person, and a
 * reply can fail to: no page is open, the tab is hidden, the request times
 * out. So every finding is written here first and stays until a page says it
 * has shown it. It is a file, not memory, because the computer may restart in
 * between, and installing updates, which the basics check itself recommends,
 * is the most ordinary reason for a restart.
 *
 * The file holds facts, never sentences: which kind of finding, when, whether
 * anything was done, and what it was about (a folder name, a task name, an
 * account name, a source address). The sentence the owner reads is built here
 * from those facts.
 *
 * This file sits in the state folder, and whatever can write there can edit
 * it. So a name read back from it is spoken only when something outside the
 * state folder vouches for it: a folder name has to be one of the folders the
 * settings list, and a task, account or address has to belong to a finding
 * the audit ledger recorded (the entry carries a short hash of the finding,
 * and the name has to hash to it). Otherwise the sentence is said without the
 * name. An edited file can make Athena repeat one of its own sentences; it
 * cannot put somebody else's words into it.
 */
export const NOTICE_KINDS = ["canary", "task", "start", "user", "logon", "door"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
const BLOCKS = ["blocked", "not-admin", "failed", "skipped"] as const;
export type NoticeBlock = (typeof BLOCKS)[number];
/** `sig` is a short hash of the finding's own signature: the same finding told twice is one entry, two findings are two. */
export type Notice = { id: string; at: string; kind: NoticeKind; cut: boolean; where?: string; subject?: string; block?: NoticeBlock; sig?: string };
export type Finding = { kind: NoticeKind; cut: boolean; where?: string; subject?: string; block?: NoticeBlock; sig?: string };
/**
 * What is waiting. `dropped` is how many findings were let go and not yet told. `total` counts every
 * finding ever let go by this file and `epoch` names the file's lifetime; the two make the id under
 * which "N were not kept" is told.
 */
export type Waiting = { items: Notice[]; dropped: number; total: number; epoch: string };

const KEEP = 5;
const TOTAL_MAX = 0xffff;
/**
 * The id under which "N earlier findings were not kept" is told and confirmed.
 *
 * It carries the running total of findings let go, not N. Confirming it says "I have been told about
 * everything up to this total", which stays true however often it is said: a page that confirms the
 * same id twice (two tabs, or a reply that was lost on the way back) takes nothing off the findings
 * let go since. The epoch ties the id to this file, so an id remembered from a file that was since
 * deleted confirms nothing.
 */
export function overflowId(epoch: string, total: number): string {
  return `0000${epoch}${Math.min(Math.max(total, 0), TOTAL_MAX).toString(16).padStart(4, "0")}`;
}
const OVERFLOW = /^0{4}([0-9a-f]{4})([0-9a-f]{4})$/;
/** Folder names as the owner would recognise them, up to three joined by 、: no path separators, no line breaks, not long. */
const WHERE = /^[^\\/\r\n\u0000-\u001f]{1,140}$/;
const ID = /^[0-9a-f]{12}$/;
/** What a subject may look like, by kind. Nothing with a scheme, a quote or a line break gets through. */
const SUBJECT: Record<NoticeKind, RegExp> = {
  canary: /^$/,
  // A task or start item: a name, not a sentence (at most four blanks), nothing with a scheme or an address in it.
  task: /^(?!.*:\/\/)(?!(?:[^ ]* ){5})[^\r\n\u0000-\u001f<>"'`$\\@+]{1,60}$/,
  start: /^(?!.*:\/\/)(?!(?:[^ ]* ){5})[^\r\n\u0000-\u001f<>"'`$\\@+]{1,60}$/,
  // "name|time": an account name in letters of any script with at most one blank, and a time as long as a Windows tick count.
  user: /^(?:ssh-key:)?[\p{L}\p{N}_.\-]{1,32}(?: [\p{L}\p{N}_.\-]{1,32})?\|\d{1,19}$/u,
  logon: /^(?:volume|(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f:]{3,45})$/i,
  // A sign at Athena's own door: one of four fixed words and the hour it was seen in. Nothing a caller sent is ever a subject.
  door: /^(?:decoy|framework-agent|burst|honeytoken)(?::\d{1,8})?$/,
};

type Stored = { items: Notice[]; total: number; told: number; epoch: string };

function clean(kind: NoticeKind, finding: { where?: unknown; subject?: unknown; block?: unknown; sig?: unknown }): Pick<Notice, "where" | "subject" | "block" | "sig"> {
  const where = typeof finding.where === "string" && WHERE.test(finding.where) ? finding.where : undefined;
  const subject = typeof finding.subject === "string" && SUBJECT[kind].test(finding.subject) ? finding.subject : undefined;
  const block = (BLOCKS as readonly string[]).includes(String(finding.block)) ? (finding.block as NoticeBlock) : undefined;
  const sig = typeof finding.sig === "string" && /^[0-9a-f]{16}$/.test(finding.sig) ? finding.sig : undefined;
  return { ...(where ? { where } : {}), ...(subject ? { subject } : {}), ...(block ? { block } : {}), ...(sig ? { sig } : {}) };
}

/** An id for a finding. Never one that could be read as the id of "N were not kept". */
function freshId(): string {
  for (;;) {
    const id = randomBytes(6).toString("hex");
    if (!OVERFLOW.test(id)) return id;
  }
}

const count = (value: unknown) => (Number.isInteger(value) && (value as number) > 0 ? Math.min(value as number, TOTAL_MAX) : 0);

async function load(file: string): Promise<Stored> {
  try {
    const raw = await readFile(file, "utf8");
    const json = JSON.parse(raw) as { items?: unknown; dropped?: unknown; total?: unknown; told?: unknown; epoch?: unknown };
    const items: Notice[] = [];
    for (const raw of Array.isArray(json.items) ? json.items : []) {
      const item = raw as Partial<Notice> | null;
      if (!item || typeof item.at !== "string" || Number.isNaN(Date.parse(item.at))) continue;
      if (!(NOTICE_KINDS as readonly string[]).includes(String(item.kind))) continue;
      const kind = item.kind as NoticeKind;
      const rest = clean(kind, item);
      // An entry without a usable id gets one derived from its content, so it is the same on every read.
      const id =
        typeof item.id === "string" && ID.test(item.id) && !OVERFLOW.test(item.id)
          ? item.id
          : createHash("sha256").update([item.at, kind, rest.where ?? "", rest.subject ?? "", item.cut === true ? "cut" : "", rest.block ?? "", rest.sig ?? ""].join("|")).digest("hex").slice(0, 12).replace(/^0000/, "1000");
      items.push({ id, at: item.at, kind, cut: item.cut === true, ...rest });
    }
    // A file written before the running total existed holds only the number not yet told.
    const total = Math.max(count(json.total), count(json.dropped));
    const told = Math.min(count(json.told), total);
    // A file without an epoch (an older format) gets one from its own content, so that it is the same on every read until the file is next written.
    const epoch = typeof json.epoch === "string" && /^[0-9a-f]{4}$/.test(json.epoch) ? json.epoch : createHash("sha256").update(raw).digest("hex").slice(0, 4);
    return { items: items.slice(-KEEP), total, told, epoch };
  } catch {
    return { items: [], total: 0, told: 0, epoch: randomBytes(2).toString("hex") };
  }
}

async function save(file: string, stored: Stored) {
  // Everything let go has been told: start the count over under a new epoch, well before it could run out.
  const spent = stored.told >= stored.total && stored.total > TOTAL_MAX / 2;
  const kept = spent ? { ...stored, total: 0, told: 0, epoch: randomBytes(2).toString("hex") } : stored;
  await writeAtomic(file, JSON.stringify({ version: 5, epoch: kept.epoch, total: kept.total, told: kept.told, items: kept.items }));
}

const waitingOf = (stored: Stored): Waiting => ({ items: stored.items, dropped: stored.total - stored.told, total: stored.total, epoch: stored.epoch });

/**
 * Keep one finding until a page has shown it. Each finding is its own entry: two trips in the same
 * folder are two things to tell. Only the very same finding (same `sig`), told again while it still
 * waits, is not kept twice. A few are kept. When one has to go, it is the oldest that is not a
 * canary trip, the new one included; the count of those let go is kept so the owner is told that
 * something is missing. Null: the new finding itself was the one let go.
 */
export async function queueNotice(file: string, finding: Finding, now = new Date()): Promise<Notice | null> {
  const stored = await load(file);
  const rest = clean(finding.kind, finding);
  const same = rest.sig ? stored.items.find((item) => item.sig === rest.sig && item.cut === finding.cut) : undefined;
  if (same) return same;
  const next: Notice = { id: freshId(), at: now.toISOString(), kind: finding.kind, cut: finding.cut, ...rest };
  const items = [...stored.items, next];
  let total = stored.total;
  while (items.length > KEEP) {
    const at = items.findIndex((item) => item.kind !== "canary");
    items.splice(at >= 0 ? at : 0, 1);
    total = Math.min(total + 1, TOTAL_MAX);
  }
  await save(file, { ...stored, items, total });
  return items.includes(next) ? next : null;
}

/** What is waiting, oldest first, and how many earlier findings were let go. Nothing is removed. */
export async function peekNotices(file: string): Promise<Waiting> {
  return waitingOf(await load(file));
}

/** Remove the findings a page says it has shown, and note how far it has been told about findings let go. */
export async function dropNotices(file: string, ids: string[]): Promise<void> {
  const wanted = new Set(ids.filter((id) => typeof id === "string" && ID.test(id)));
  if (!wanted.size) return;
  const stored = await load(file);
  const items = stored.items.filter((item) => !wanted.has(item.id));
  let told = stored.told;
  for (const id of wanted) {
    const hit = OVERFLOW.exec(id);
    // Only an id made for this file counts, and only up to what has really been let go.
    if (hit && hit[1] === stored.epoch) told = Math.max(told, Math.min(parseInt(hit[2], 16), stored.total));
  }
  if (items.length !== stored.items.length || told !== stored.told) await save(file, { ...stored, items, told });
}

/** Hand over what is waiting and empty the file at once. For a caller that cannot say what it has shown. */
export async function takeNotices(file: string): Promise<Waiting> {
  const stored = await load(file);
  if (stored.items.length || stored.total !== stored.told) await save(file, { ...stored, items: [], told: stored.total });
  return waitingOf(stored);
}

const SAID: Record<NoticeKind, (notice: { where: string | null; subject: string | null; block: NoticeBlock | null }) => string> = {
  canary: ({ where }) =>
    `${where ? `${where.split("、").map((name) => `「${name}」`).join("")}文件夹里的诱饵文件` : "诱饵文件或它的清单"}被改写、删除或改名了。成批改写文件的程序最先碰到的就是它们：先别关机，看看放重要文件的文件夹里有没有文件被改了后缀或打不开。如果是你自己整理时动的，运行 npm run basics -- canary reset。`,
  task: ({ subject }) => `这台电脑上多了一个计划任务${subject ? `「${subject}」` : ""}。`,
  start: ({ subject }) => `这台电脑上多了一个开机启动项${subject ? `「${subject}」` : ""}。`,
  user: ({ subject }) => {
    // The stored subject is the claim token "name|time"; only the name is for the owner.
    const name = subject ? subject.split("|")[0] : "";
    if (name.startsWith("ssh-key:")) return `账户 ${name.slice(8)} 的 SSH 授权公钥被改过。`;
    return `这台电脑上多了一个本地账户，或者有账户的凭据被改了${name ? `（${name}）` : ""}。`;
  },
  logon: ({ subject, block }) =>
    `短时间里出现了成堆的登录失败${subject && subject !== "volume" ? `，来源 ${subject}` : ""}。${
      block === "blocked" ? "当时挡住了这个来源的入站，三十分钟后撤掉。" : block === "skipped" ? "这台系统上我不写防火墙规则，只记下了来源。" : block ? "入站规则没有写成，只记下了来源。" : ""
    }`,
  // `block: "skipped"` on a door notice: the door was only counting (ATHENA_DECOYS=0) and did not answer or refuse.
  door: ({ subject, block }) => {
    // The subject is "sign:hour"; only the sign is said.
    const sign = subject ? subject.split(":")[0] : "";
    return sign === "honeytoken"
      ? "Athena 门口的诱饵页面里的假凭据被人拿回来用了：有人读过那张假页面，并且在试里面的东西。"
      : sign === "framework-agent"
        ? `带着自动化攻击框架默认用户代理的请求到过 Athena 的门口，${block === "skipped" ? "当时拒绝关着，只记了数。" : "当时已经拒绝。"}`
        : sign === "burst"
          ? "Athena 的门口有过一分钟里上百个不同地址的请求，一半以上是错误。"
          : sign === "decoy"
            ? `Athena 的门口有人请求过诱饵地址，${block === "skipped" ? "当时诱饵页面关着，只记了数。" : "当时用一张假页面回了它。"}`
            : "Athena 的门口有过可疑的请求。";
  },
};

/** When a finding was made, as the owner's clock shows it. */
export function noticeTime(notice: Notice): string {
  const at = new Date(notice.at);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${at.getMonth() + 1} 月 ${at.getDate()} 日 ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** The short hash under which a finding is written to the audit ledger and kept in its notice. */
export function findingSig(signature: string): string {
  return createHash("sha256").update(signature).digest("hex").slice(0, 16);
}

/**
 * The sentence for a waiting finding, with the time it was found.
 *
 * `known` is what vouches for a name from outside the state folder: `folders` are the names of the
 * folders the settings list for canaries, and `sigs` are the hashes of the findings the audit
 * ledger recorded. A folder name is used only if it is one of the first; a task, account or address
 * only if the notice's hash is among the second and the name itself hashes to it.
 */
export function speakNotice(notice: Notice, known: { folders?: string[]; sigs?: string[] } = {}): string {
  const names = (notice.where ?? "").split("、").filter((name) => name && (known.folders ?? []).includes(name));
  const where = names.length ? names.join("、") : null;
  const vouched = Boolean(notice.subject && notice.sig && (known.sigs ?? []).includes(notice.sig) && findingSig(`${notice.kind}:${notice.subject}`) === notice.sig);
  const subject = vouched ? (notice.subject as string) : null;
  // "Handled" is all that is claimed: the ledger may have selected a move without promoting it, and
  // a pause of model calls ends with the process, so its length is not stated.
  // Of the signs at the door only a decoy credential coming back pauses the outside model calls; the others are cut on the ledger and no more.
  const paused = notice.kind !== "door" || (subject ?? "").startsWith("honeytoken");
  const after = notice.cut ? (paused ? "当时已经处理：暂停了对外模型调用，账本里记了一行。" : "当时已经处理：账本里记了一行。") : "当时没有落刀。";
  return `（${noticeTime(notice)} 发现的）${SAID[notice.kind]({ where, subject, block: notice.block ?? null })}${after}现在的情况说「体检」可以看到。`;
}

/** Told when findings had to be let go because too many were waiting. */
export function speakOverflow(dropped: number): string {
  return `另有 ${dropped} 件更早的发现没有留在这里：等着的太多了。它们在审计账本里（local_breaker）可以看到。`;
}
