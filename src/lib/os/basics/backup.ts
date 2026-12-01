import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "crypto";
import { constants as fsConstants, createReadStream } from "fs";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, unlink, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { PrismaClient } from "@prisma/client";
import type { Grade } from "./patch";

/**
 * Backups of Athena's own ledger that survive what the ledger does not.
 *
 * The lesson this answers: in the ransomware case the Bank of Japan described,
 * the backups that sat online were encrypted together with the systems. So a
 * backup counts here only when it is somewhere the live ledger is not: another
 * device, ideally one that is unplugged afterwards. Each snapshot is a
 * consistent copy (SQLite `VACUUM INTO`), has a sha256 manifest, and can be
 * proven restorable: verification copies it to a temporary folder, opens it
 * and runs SQLite's integrity check there, without writing to the medium.
 *
 * Athena writes only into the folder the owner names in ATHENA_BACKUP_DIR and
 * only files called `athena-ledger-<time>.*`. It never deletes anything else.
 */
export const SNAPSHOT_NAME = /^athena-ledger-(\d{8}T\d{6}Z)\.(db|db\.enc|json)$/;
export const KEEP_SNAPSHOTS = 14;
export const BACKUP_ATTENTION_DAYS = 7;
export const BACKUP_ACTION_DAYS = 30;
const MAGIC = Buffer.from("ATHB1\n", "latin1");

export type Manifest = {
  athena: "ledger-backup-v1";
  file: string;
  encrypted: boolean;
  bytes: number;
  sha256: string;
  createdAt: string;
  rows: number;
  tables: Record<string, number>;
};

export type BackupResult =
  | { ok: true; manifest: Manifest; dir: string; sameDevice: boolean; removed: number }
  | { ok: false; reason: string };

export function stampOf(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

/** Where the live ledger file is, asked of SQLite itself rather than re-derived from DATABASE_URL. */
export async function ledgerFile(prisma: PrismaClient): Promise<string | null> {
  try {
    const rows = (await prisma.$queryRawUnsafe("PRAGMA database_list")) as { name?: string; file?: string }[];
    return rows.find((row) => row.name === "main")?.file || null;
  } catch {
    return null;
  }
}

export async function tableCounts(prisma: PrismaClient): Promise<Record<string, number>> {
  const tables = (await prisma.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_prisma_migrations' ORDER BY name",
  )) as { name: string }[];
  const counts: Record<string, number> = {};
  for (const { name } of tables) {
    // Names come from sqlite_master; they are still checked before being placed in SQL.
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
    const rows = (await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM "${name}"`)) as { n: bigint | number }[];
    counts[name] = Number(rows[0]?.n ?? 0);
  }
  return counts;
}

/** scrypt + AES-256-GCM. File layout: magic, 16-byte salt, 12-byte nonce, ciphertext, 16-byte tag. */
export function encryptBuffer(plain: Buffer, passphrase: string): Buffer {
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", scryptSync(passphrase, salt, 32), nonce);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, salt, nonce, body, cipher.getAuthTag()]);
}

export function decryptBuffer(data: Buffer, passphrase: string): Buffer | null {
  if (data.length < MAGIC.length + 44 || !data.subarray(0, MAGIC.length).equals(MAGIC)) return null;
  const salt = data.subarray(MAGIC.length, MAGIC.length + 16);
  const nonce = data.subarray(MAGIC.length + 16, MAGIC.length + 28);
  const tag = data.subarray(data.length - 16);
  try {
    const decipher = createDecipheriv("aes-256-gcm", scryptSync(passphrase, salt, 32), nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data.subarray(MAGIC.length + 28, data.length - 16)), decipher.final()]);
  } catch {
    return null;
  }
}

export function usablePassphrase(value: string | undefined): string | null {
  const phrase = (value ?? "").trim();
  return phrase.length >= 12 ? phrase : null;
}

/** A backup folder inside the folder that holds the ledger is on the same device by construction. */
export async function sameDevice(a: string, b: string): Promise<boolean> {
  try {
    const [left, right] = await Promise.all([stat(a), stat(b)]);
    return left.dev === right.dev;
  } catch {
    return false;
  }
}

/**
 * Remove Athena's own snapshot files beyond the newest `keep`. Nothing else in the folder is touched.
 *
 * A name dated later than now is not ranked and not removed: fourteen such names, planted or left
 * by a clock that once ran ahead, would otherwise push every new snapshot out as "the oldest".
 * The snapshot just written (`protect`) is never removed, whatever the folder holds.
 */
export async function removeOld(dir: string, keep: number, options: { protect?: string; now?: Date } = {}): Promise<number> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((name) => SNAPSHOT_NAME.test(name));
  const latest = stampOf(new Date((options.now ?? new Date()).getTime() + 60_000));
  const stamps = [...new Set(names.map((name) => SNAPSHOT_NAME.exec(name)?.[1] as string))].filter((stamp) => stamp <= latest).sort().reverse();
  let removed = 0;
  for (const stamp of stamps.slice(keep)) {
    if (stamp === options.protect) continue;
    for (const name of names.filter((item) => item.includes(stamp))) {
      await unlink(path.join(dir, name)).then(() => (removed += 1)).catch(() => undefined);
    }
  }
  return removed;
}

/**
 * Write one snapshot of the ledger into `dir` and record it. The snapshot is
 * taken by SQLite itself, so it is consistent even while Athena is running.
 */
export async function createBackup(input: { prisma: PrismaClient; dir: string; passphrase?: string | null; now?: Date }): Promise<BackupResult> {
  const dir = path.resolve(input.dir);
  const live = await ledgerFile(input.prisma);
  if (!live) return { ok: false, reason: "找不到账本文件。" };
  try {
    await mkdir(dir, { recursive: true });
    if (!(await lstat(dir)).isDirectory()) return { ok: false, reason: "备份位置不是一个文件夹。" };
  } catch (error) {
    return { ok: false, reason: `备份位置打不开：${error instanceof Error ? error.message.slice(0, 120) : "未知错误"}` };
  }
  const now = input.now ?? new Date();
  const stamp = stampOf(now);
  const plain = path.join(dir, `athena-ledger-${stamp}.db`);
  const manifestPath = path.join(dir, `athena-ledger-${stamp}.json`);
  // None of the three names may exist yet, as a file or as a link. A link left on the medium under
  // one of these names would otherwise send the write to wherever it points.
  for (const name of [plain, `${plain}.enc`, manifestPath]) {
    if (await lstat(name).catch(() => null)) return { ok: false, reason: "这一秒的快照名字已经被占用了，稍后再试。" };
  }
  let scratch: string | null = null;
  const created: string[] = [];
  let snapshot: PrismaClient | null = null;
  try {
    // SQLite writes the snapshot into a local temporary folder only this account can read. What goes
    // onto the medium is created exclusively, which never follows a link and never overwrites.
    scratch = await mkdtemp(path.join(os.tmpdir(), "athena-backup-"));
    const local = path.join(scratch, "ledger.db");
    if (/['"\u0000-\u001f]/.test(local)) return { ok: false, reason: "临时路径里有引号或控制字符。" };
    await input.prisma.$executeRawUnsafe(`VACUUM INTO '${local}'`);
    // The rows are counted in the snapshot, not in the live ledger: the server may have written a row
    // between the two, and the restore drill would then find the snapshot "short" of its own manifest.
    snapshot = new PrismaClient({ datasources: { db: { url: `file:${local}` } } });
    const tables = await tableCounts(snapshot);
    await snapshot.$disconnect();
    snapshot = null;
    const file = input.passphrase ? `${plain}.enc` : plain;
    if (input.passphrase) await writeFile(file, encryptBuffer(await readFile(local), input.passphrase), { flag: "wx" });
    else await copyFile(local, file, fsConstants.COPYFILE_EXCL);
    created.push(file);
    const manifest: Manifest = {
      athena: "ledger-backup-v1",
      file: path.basename(file),
      encrypted: Boolean(input.passphrase),
      bytes: (await stat(file)).size,
      sha256: await sha256File(file),
      createdAt: now.toISOString(),
      rows: Object.values(tables).reduce((sum, n) => sum + n, 0),
      tables,
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 1), { encoding: "utf8", flag: "wx" });
    created.push(manifestPath);
    const same = await sameDevice(dir, path.dirname(live));
    await input.prisma.backupRecord.create({
      data: { fileName: manifest.file, location: dir, deviceId: String((await stat(dir)).dev), sameDevice: same, bytes: manifest.bytes, sha256: manifest.sha256, rows: manifest.rows },
    });
    return { ok: true, manifest, dir, sameDevice: same, removed: await removeOld(dir, KEEP_SNAPSHOTS, { protect: stamp, now }) };
  } catch (error) {
    // Only what this call created is removed.
    for (const name of created) await unlink(name).catch(() => undefined);
    return { ok: false, reason: `没有写成快照：${error instanceof Error ? error.message.slice(0, 160) : "未知错误"}` };
  } finally {
    await snapshot?.$disconnect().catch(() => undefined);
    if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * `attempted` is false when the restore could not even be tried (no passphrase): that is not a failed restore.
 * `sha256` is the digest of the snapshot as it is on the medium now, when it could be read.
 */
export type VerifyResult = { ok: boolean; attempted: boolean; file: string; reason: string; rows: number | null; sha256: string | null; matchesManifest: boolean };

async function readManifest(file: string): Promise<Manifest | null> {
  try {
    const manifestPath = file.replace(/\.db(\.enc)?$/, ".json");
    if ((await stat(manifestPath)).size > 200_000) return null;
    const json = JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
    return json && json.athena === "ledger-backup-v1" && typeof json.sha256 === "string" ? json : null;
  } catch {
    return null;
  }
}

/**
 * Prove one snapshot can be restored: its bytes match the manifest, and a copy
 * of it opens as a database, passes SQLite's integrity check and holds the
 * rows the manifest lists. The copy lives in a temporary folder that is removed.
 */
export async function verifyBackup(file: string, passphrase?: string | null): Promise<VerifyResult> {
  const target = path.resolve(file);
  let digest: string | null = null;
  let matchesManifest = false;
  const fail = (reason: string, attempted = true): VerifyResult => ({ ok: false, attempted, file: target, reason, rows: null, sha256: digest, matchesManifest });
  if (!SNAPSHOT_NAME.test(path.basename(target)) || target.endsWith(".json")) return fail("这不是 Athena 的账本快照。");
  const manifest = await readManifest(target);
  if (!manifest) return fail("旁边没有可读的清单文件。");
  try {
    digest = await sha256File(target);
  } catch {
    return fail("快照读不出来。");
  }
  if (digest !== manifest.sha256) return fail("快照的内容和清单里的 sha256 对不上：文件被改过或损坏了。");
  matchesManifest = true;
  const scratch = await mkdtemp(path.join(os.tmpdir(), "athena-restore-"));
  const copy = path.join(scratch, "ledger.db");
  const result = await drill(target, copy, manifest, passphrase, digest, fail);
  // The copy is the ledger in the clear, also when the snapshot was encrypted. On Windows a file that
  // was just open can refuse to go for a moment, so the removal is tried a few times, and a copy that
  // is still there afterwards is named.
  const removed = await rm(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).then(
    () => true,
    () => false,
  );
  if (removed || !(await lstat(copy).catch(() => null))) return result;
  return { ...result, reason: `${result.reason} 演练用的临时副本没能删掉：${copy}。里面是这份账本的明文，请手动删除。` };
}

async function drill(
  target: string,
  copy: string,
  manifest: NonNullable<Awaited<ReturnType<typeof readManifest>>>,
  passphrase: string | null | undefined,
  digest: string | null,
  fail: (reason: string, attempted?: boolean) => VerifyResult,
): Promise<VerifyResult> {
  const matchesManifest = true;
  let client: PrismaClient | null = null;
  try {
    if (manifest.encrypted) {
      if (!passphrase) return fail("这份快照是加密的，需要 ATHENA_BACKUP_PASSPHRASE 才能演练恢复。文件的 sha256 和清单一致，没有被改过。", false);
      const plain = decryptBuffer(await readFile(target), passphrase);
      if (!plain) return fail("口令不对，或者快照损坏：解不开。");
      await writeFile(copy, plain);
    } else {
      await copyFile(target, copy);
    }
    client = new PrismaClient({ datasources: { db: { url: `file:${copy}` } } });
    const check = (await client.$queryRawUnsafe("PRAGMA integrity_check")) as { integrity_check?: string }[];
    if (check[0]?.integrity_check !== "ok") return fail("SQLite 的完整性检查没有通过。");
    const counts = await tableCounts(client);
    const rows = Object.values(counts).reduce((sum, n) => sum + n, 0);
    if (rows !== manifest.rows) return { ok: false, attempted: true, file: target, reason: `行数和清单不一致（清单 ${manifest.rows}，快照 ${rows}）。`, rows, sha256: digest, matchesManifest };
    return { ok: true, attempted: true, file: target, reason: "sha256 一致，能打开，完整性检查通过，行数和清单一致。", rows, sha256: digest, matchesManifest };
  } catch (error) {
    return fail(`恢复演练失败：${error instanceof Error ? error.message.slice(0, 160) : "未知错误"}`);
  } finally {
    await client?.$disconnect().catch(() => undefined);
  }
}

export async function newestSnapshot(dir: string): Promise<string | null> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((name) => SNAPSHOT_NAME.test(name) && !name.endsWith(".json")).sort();
  return names.length ? path.join(dir, names[names.length - 1]) : null;
}

export type BackupPosture = {
  configured: boolean;
  count: number;
  newestAt: string | null;
  ageDays: number | null;
  sameDevice: boolean | null;
  encrypted: boolean | null;
  verified: boolean | null;
  /** Whether the folder of the newest backup can be reached right now. Unreachable after a backup is the good state. */
  mediumOnline: boolean | null;
  grade: Grade;
  note: string;
};

/** What the records say about backups. Works when the medium is unplugged: the records are in the ledger. */
export async function backupPosture(input: { prisma: PrismaClient; dir: string | null; now?: number }): Promise<BackupPosture> {
  const now = input.now ?? Date.now();
  const rows = await input.prisma.backupRecord.findMany({ orderBy: { at: "desc" }, take: 50 });
  const newest = rows[0] ?? null;
  const base = { configured: Boolean(input.dir), count: rows.length };
  if (!newest) {
    return {
      ...base,
      newestAt: null,
      ageDays: null,
      sameDevice: null,
      encrypted: null,
      verified: null,
      mediumOnline: null,
      grade: "action",
      note: input.dir ? "配了备份位置，但还没有备份过。" : "账本没有任何备份，也没有配备份位置。",
    };
  }
  const ageDays = Math.max(0, Math.floor((now - newest.at.getTime()) / 86_400_000));
  const online = await stat(newest.location).then((entry) => entry.isDirectory()).catch(() => false);
  const encrypted = newest.fileName.endsWith(".enc");
  const problems: string[] = [];
  let grade: Grade = "ok";
  const raise = (to: Grade) => {
    if (to === "action" || (to === "attention" && grade === "ok")) grade = to;
  };
  if (newest.verifyOk === false) {
    raise("action");
    problems.push("最近一份备份的恢复演练没有通过");
  }
  if (ageDays > BACKUP_ACTION_DAYS) {
    raise("action");
    problems.push(`最近一份备份是 ${ageDays} 天前的`);
  } else if (ageDays > BACKUP_ATTENTION_DAYS) {
    raise("attention");
    problems.push(`最近一份备份是 ${ageDays} 天前的`);
  }
  if (newest.sameDevice) {
    raise("attention");
    problems.push("备份和账本在同一块盘上，盘坏了或被加密时两份一起没");
  } else if (online) {
    raise("attention");
    problems.push("备份介质现在还接在这台电脑上，能被这台电脑上的程序改写；备份完拔掉更稳");
  }
  if (newest.verifyOk == null) {
    raise("attention");
    problems.push("还没有做过恢复演练");
  }
  return {
    ...base,
    newestAt: newest.at.toISOString(),
    ageDays,
    sameDevice: newest.sameDevice,
    encrypted,
    verified: newest.verifyOk,
    mediumOnline: online,
    grade,
    note: problems.length ? `${problems.join("；")}。` : `最近一份备份在 ${ageDays} 天内，放在另一块盘上，介质现在不在线，恢复演练通过。`,
  };
}

/**
 * Record a verification result on the matching backup row, and return the result that stands.
 *
 * The manifest lies next to the snapshot, so whoever can rewrite one can rewrite the other. The
 * digest Athena wrote into its own ledger when it made the backup is the one that cannot be edited
 * on the medium: a snapshot that agrees with its manifest but not with the ledger is not the file
 * Athena wrote, and the drill fails.
 */
export async function noteVerification(prisma: PrismaClient, result: VerifyResult): Promise<VerifyResult> {
  if (!result.attempted && !result.sha256) return result;
  const row = await prisma.backupRecord.findFirst({ where: { fileName: path.basename(result.file) }, orderBy: { at: "desc" } });
  if (!row) return result.ok ? { ...result, reason: `${result.reason}账本里没有这份快照的记录，所以只和它旁边的清单核对过。` } : result;
  // A snapshot that does not even match its own manifest already has the right explanation.
  const final: VerifyResult =
    result.matchesManifest && result.sha256 && result.sha256 !== row.sha256
      ? { ...result, ok: false, attempted: true, reason: "快照和它旁边的清单对得上，但和备份时记在账本里的 sha256 不一样：这不是 Athena 当时写下的那一份。" }
      : result;
  if (final.attempted) await prisma.backupRecord.update({ where: { id: row.id }, data: { verifiedAt: new Date(), verifyOk: final.ok } });
  return final;
}
