import type { PrismaClient } from "@prisma/client";
import { listRuns, loadRun } from "../security-audit/run";

/**
 * Three numbers for the quality of Athena's own defensive work.
 *
 * A defender who lets a model find problems needs to know how often the
 * findings are wrong, how often the person in charge accepts them, and how
 * often an accepted change has to be taken back. Those are the three figures
 * OpenAI showed for its internal process. Athena measures the same three
 * things on its own records, with its own definitions:
 *
 *   1. refuted at verification: of the audit candidates that reached the
 *      independent check, the share it refuted;
 *   2. accepted by the owner: of the proposals a person decided (governance
 *      verdicts and gate decisions), the share approved;
 *   3. taken back: rollbacks divided by promotions.
 *
 * A rate is shown only from five decisions up. Below that the counts are
 * given as they are, because a percentage of three is not a measurement.
 */
export const MIN_SAMPLE = 5;

export type Ratio = { num: number; den: number; rate: number | null };

export type DefenseMetrics = {
  refutedAtVerification: Ratio;
  acceptedByOwner: Ratio;
  takenBack: Ratio;
};

export function ratio(num: number, den: number): Ratio {
  return { num, den, rate: den >= MIN_SAMPLE ? Math.round((num / den) * 1000) / 10 : null };
}

export function speakRatio(label: string, value: Ratio, unit: string): string {
  if (value.den === 0) return `${label}：还没有${unit}。`;
  if (value.rate == null) return `${label}：${value.num}/${value.den}（不到 ${MIN_SAMPLE} 个${unit}，先不算比例）。`;
  return `${label}：${value.rate}%（${value.num}/${value.den}）。`;
}

export async function readMetrics(prisma: PrismaClient, root = process.cwd(), auditHome?: string): Promise<DefenseMetrics> {
  let refuted = 0;
  let verified = 0;
  for (const dir of await listRuns(root, auditHome)) {
    const run = await loadRun(dir);
    if (!run) continue;
    refuted += run.rejected.length;
    verified += run.rejected.length + run.leads.length + run.confirmed.length;
  }
  const count = (action: string, actor?: string) => prisma.auditEvent.count({ where: actor ? { action, actor } : { action } });
  const [gateYes, gateNo, govYes, govNo, promotions, rollbacks] = await Promise.all([
    count("gate_approve", "human"),
    count("gate_reject", "human"),
    count("approved_by_human", "human"),
    count("rejected", "human"),
    count("promote"),
    count("rollback", "human"),
  ]);
  return {
    refutedAtVerification: ratio(refuted, verified),
    acceptedByOwner: ratio(gateYes + govYes, gateYes + gateNo + govYes + govNo),
    takenBack: ratio(rollbacks, promotions),
  };
}

export function speakMetrics(metrics: DefenseMetrics): string {
  return [
    speakRatio("验证时驳回", metrics.refutedAtVerification, "经过独立验证的候选发现"),
    speakRatio("人采纳", metrics.acceptedByOwner, "人做过决定的提案"),
    speakRatio("事后回滚", metrics.takenBack, "晋升"),
  ].join(" ");
}
