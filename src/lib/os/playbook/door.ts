import { readFile } from "fs/promises";
import path from "path";
import type { BreakerDecision } from "../local-breaker";

/**
 * What the front server noticed at Athena's own door (scripts/door-watch.cjs), turned into findings
 * for the watch. The record holds counts and times only: no path, address or user agent a caller
 * sent is in it, so nothing a caller wrote can reach the owner through here.
 *
 * Each kind of sign lands on a module Athena already has. A caller that works through decoy
 * addresses, or a minute of a hundred paths, is a machine repeating itself: the existing answer to
 * "a highly repetitive sequence" is to raise the density of decoys. A decoy credential coming back
 * is a request carrying a field Athena knows was leaked: the existing answer is to isolate the
 * inbound channel. No action is added.
 */
export type DoorSign = "decoy" | "framework-agent" | "burst" | "honeytoken";
export const DOOR_SIGNS: DoorSign[] = ["honeytoken", "framework-agent", "burst", "decoy"];
/** A sign counts as news for this long after it was last seen. The watch reads every minute. */
const FRESH_MS = 10 * 60_000;

export type DoorReading = { sign: DoorSign; count: number; last: number }[];

/** The signs seen at the door in the last few minutes. Empty when there is no record or it cannot be read. */
export async function readDoorSigns(stateDir: string, now = Date.now()): Promise<DoorReading> {
  try {
    const json = JSON.parse(await readFile(path.join(stateDir, "door-watch.json"), "utf8")) as { signs?: Record<string, { count?: unknown; last?: unknown }> };
    const out: DoorReading = [];
    for (const sign of DOOR_SIGNS) {
      const entry = json.signs?.[sign];
      if (!entry || typeof entry.last !== "number" || !Number.isFinite(entry.last)) continue;
      // A time in the future is not a time this record could have written.
      if (entry.last > now + 60_000 || now - entry.last > FRESH_MS) continue;
      out.push({ sign, count: Number.isInteger(entry.count) ? Math.max(1, entry.count as number) : 1, last: entry.last });
    }
    return out;
  } catch {
    return [];
  }
}

const FACT: Record<DoorSign, string> = {
  decoy: "Athena 的门口有人请求了诱饵地址：那些地址 Athena 的页面从来不用，自动探路的程序才会先去试。已经用一张没有用处的假页面慢慢回了它。",
  "framework-agent": "带着自动化攻击框架默认用户代理的请求到了 Athena 的门口，已经拒绝。",
  burst: "Athena 的门口一分钟里来了上百个不同地址的请求，一半以上是错误：这是程序在逐个试路径的样子。",
  honeytoken: "诱饵页面里的假凭据被人拿回来用了：有人读过那张假页面，并且在试里面的东西。",
};

/** One finding per kind of sign, the weightiest first. */
export function decideDoor(reading: DoorReading): BreakerDecision[] {
  return DOOR_SIGNS.filter((sign) => reading.some((item) => item.sign === sign)).map((sign) => ({
    kind: "door" as const,
    slug: sign === "honeytoken" ? ("id-incinerator" as const) : ("antibody-plane" as const),
    policy: sign === "honeytoken" ? ("personalized_from_leak" as const) : ("repetitive_sequence" as const),
    seen: sign === "honeytoken" ? "请求里带着已知是诱饵的凭据" : "门口的请求像机器一样重复",
    fact: `${FACT[sign]}这台电脑上没有改动任何东西。`,
    subject: sign,
    blockIp: null,
    signature: `door:${sign}`,
  }));
}
