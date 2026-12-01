import { createHash } from "crypto";
import {
  ACTUATOR_LABEL,
  CLOSED_ACTUATORS,
  CRS_LAYERS,
  FORBIDDEN,
  POLICY_LABEL,
  entityStep,
  fitnessOf,
  groupRelative,
  planMtd,
  redDisturb,
  reviewCall,
  reviewPatch,
  shapeFingerprint,
  type ActuatorId,
  type EntityState,
  type PolicyClass,
} from "./constitution";

import { readArtexMove } from "./adversary-artex";
import { isQuestionOnly, matchSymptom } from "./triage";

export { CRS_LAYERS as UPGRADE_LAYERS, planMtd, reviewCall, reviewPatch };

export function attest(killSwitch: boolean) {
  const body = JSON.stringify({
    actuators: CLOSED_ACTUATORS,
    forbidden: FORBIDDEN,
    layers: CRS_LAYERS.map((layer) => layer.id),
    catalogSize: CLOSED_ACTUATORS.length,
    killSwitch,
  });
  return {
    hardware: "none" as const,
    mode: "software-root" as const,
    digest: createHash("sha256").update(body).digest("hex"),
    catalogSize: CLOSED_ACTUATORS.length,
    killSwitch,
  };
}

export function planRepair(summary = "收紧令牌校验，不新增动作") {
  return reviewPatch(summary);
}

const ARENA: EntityState = { hosts: 6, rules: 4, exposures: 3, privileges: 4 };

export function selfPlay(rounds = 3): {
  policy: PolicyClass;
  actuator: ActuatorId;
  fitness: number;
  advantage: number;
} {
  let state = { ...ARENA };
  const rewards: number[] = [];
  const trace: { policy: PolicyClass; actuator: ActuatorId; fitness: number }[] = [];
  for (let i = 0; i < rounds; i += 1) {
    const metrics = redDisturb(state);
    const finger = shapeFingerprint(metrics);
    const actuator = planMtd(finger.policy);
    const review = reviewCall(actuator);
    const chosen = review.allow ? actuator : "approved_segment";
    const physical = chosen === "clamp_setpoint" ? 0.5 : 0;
    const fitness = fitnessOf(4, 0.5, physical);
    rewards.push(fitness);
    trace.push({ policy: finger.policy, actuator: chosen, fitness });
    state = entityStep(state, chosen);
  }
  const advantage = groupRelative(rewards);
  const last = trace[trace.length - 1];
  return {
    policy: last.policy,
    actuator: last.actuator,
    fitness: last.fitness,
    advantage: advantage[advantage.length - 1] ?? 0,
  };
}

export type UpgradeRow = { phase: 1 | 2 | 3; name: string; result: string };

export type UpgradeBoard = {
  headline: string;
  catalogSize: number;
  rows: UpgradeRow[];
};

export function upgradeBoard(killSwitch: boolean): UpgradeBoard {
  const proof = attest(killSwitch);
  const repair = planRepair();
  const round = selfPlay();
  const byId = new Map(CRS_LAYERS.map((layer) => [layer.id, layer]));
  const row = (id: (typeof CRS_LAYERS)[number]["id"], result: string): UpgradeRow => {
    const layer = byId.get(id)!;
    return { phase: layer.phase, name: layer.name, result };
  };
  return {
    headline: `次世代六层已接上。动作仍是 ${proof.catalogSize} 个。信任根是软件证明。`,
    catalogSize: proof.catalogSize,
    rows: [
      row("sentinel", reviewCall("isolate").allow ? "越界即重置" : "未接入"),
      row("enclave", `${proof.digest.slice(0, 12)} · 无硬件包厢`),
      row("repair", repair.accept ? "提案在闸门" : repair.reason),
      row("fingerprint", POLICY_LABEL[round.policy]),
      row("mtd", ACTUATOR_LABEL[round.actuator]),
      row("selfplay", `适应度 ${round.fitness}`),
    ],
  };
}

export function upgradeSpeech(killSwitch: boolean): string {
  const board = upgradeBoard(killSwitch);
  return [board.headline, ...board.rows.map((item) => `${item.phase} ${item.name}  ${item.result}`)].join("\n");
}

/**
 * The owner's line → one existing move, or null.
 *
 * ARTEX-attributed telemetry first (anchored on ARTEX-unique fingerprints),
 * then the two-cue symptom rules in triage.ts. A question that reports nothing
 * is never a move, and there is no catch-all: mentioning 对方 / 防守 / 供应商
 * no longer cuts anything or claims a tool burst that nobody reported.
 */
export function readOpponentMove(text: string): { policy: PolicyClass; slug: string; seen: string } | null {
  if (!isQuestionOnly(text)) {
    const artex = readArtexMove(text);
    if (artex) return artex;
  }
  // matchSymptom applies the same question gate itself, except for a rule that demands a change stated
  // as a fact ("诱饵文件内容变了，帮我看看怎么回事" reports first and asks second).
  const found = matchSymptom(text);
  // A match that reads like the owner's own planned work is put to them as a
  // question by the route; it is not a move until they confirm it.
  if (!found || found.tier !== "auto") return null;
  return { policy: found.policy, slug: found.slug, seen: found.seen };
}

export function refusesActiveProbe(text: string): boolean {
  return /模糊测试|fuzz|崩溃包|\bpoc\b|\bpov\b|提取崩溃|注入探针|指纹探针|识别底座|识别模型|多跳提权|攻击路径图谱|端口混淆|路由变异|记录攻击工具链|红队找洞/i.test(
    text,
  );
}
