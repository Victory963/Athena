import type { PrismaClient } from "@prisma/client";
import type { Grade } from "./patch";

/**
 * Data that has outlived its purpose.
 *
 * "Delete customer information that is past its retention period" was one of
 * the three countermeasures named for the ransomware case: what is no longer
 * kept cannot be stolen. Athena's own equivalent is its audit ledger, which
 * holds what the owner said to it (up to 240 characters a line) and what it
 * did. This reading counts the rows older than the period the owner set.
 *
 * Nothing is deleted by a reading, by the chat or by the page. Deleting is a
 * separate, explicit terminal command (`npm run basics -- prune --yes`), and
 * it leaves one audit line saying how many rows went.
 */
export const DEFAULT_RETENTION_DAYS = 180;

export function retentionDays(raw: string | undefined): number {
  const days = Number(raw);
  return Number.isInteger(days) && days >= 30 && days <= 3650 ? days : DEFAULT_RETENTION_DAYS;
}

export type RetentionReading = {
  days: number;
  auditTotal: number;
  auditExpired: number;
  postureExpired: number;
  oldestAt: string | null;
  grade: Grade;
  note: string;
};

export function cutoff(days: number, now: number): Date {
  return new Date(now - days * 86_400_000);
}

export function gradeRetention(expired: number): Grade {
  return expired > 0 ? "attention" : "ok";
}

export async function readRetention(prisma: PrismaClient, days: number, now = Date.now()): Promise<RetentionReading> {
  const before = cutoff(days, now);
  const [auditTotal, auditExpired, postureExpired, oldest] = await Promise.all([
    prisma.auditEvent.count(),
    prisma.auditEvent.count({ where: { at: { lt: before } } }),
    prisma.postureCheck.count({ where: { at: { lt: before } } }),
    prisma.auditEvent.findFirst({ orderBy: { at: "asc" }, select: { at: true } }),
  ]);
  const expired = auditExpired + postureExpired;
  return {
    days,
    auditTotal,
    auditExpired,
    postureExpired,
    oldestAt: oldest?.at.toISOString() ?? null,
    grade: gradeRetention(expired),
    note: expired
      ? `审计账本里有 ${auditExpired} 条记录、体检历史里有 ${postureExpired} 条记录超过了 ${days} 天的保留期。它们里面有你说过的话。要删掉，在终端运行 npm run basics -- prune --yes。`
      : `没有超过 ${days} 天保留期的记录（审计账本共 ${auditTotal} 条）。`,
  };
}

/** Delete what is past the retention period, and say so in the ledger. Only the terminal command calls this. */
export async function pruneExpired(prisma: PrismaClient, days: number, now = Date.now()): Promise<{ audit: number; posture: number }> {
  const before = cutoff(days, now);
  const [audit, posture] = await prisma.$transaction([
    prisma.auditEvent.deleteMany({ where: { at: { lt: before } } }),
    prisma.postureCheck.deleteMany({ where: { at: { lt: before } } }),
  ]);
  await prisma.auditEvent.create({
    data: {
      actor: "human",
      moduleSlug: "basics",
      action: "retention_prune",
      detail: `保留期 ${days} 天：删除审计记录 ${audit.count} 条、体检记录 ${posture.count} 条。`,
    },
  });
  return { audit: audit.count, posture: posture.count };
}
