import { readFile, stat } from "fs/promises";
import path from "path";
import type { BreakerDecision } from "../local-breaker";

/**
 * What the front server noticed at Athena's own door (scripts/door-watch.cjs), turned into findings
 * for the watch. The record holds counts and times only: no path, address or user agent a caller
 * sent is in it, so nothing a caller wrote can reach the owner through here.
 *
 * Each kind of sign lands on a module Athena already has. A caller that works through decoy
 * addresses, or a minute of a hundred paths, is a machine repeating itself: the existing answer to
 * "a highly repetitive sequence" is the antibody plane's, to raise the density of decoys
 * (deception_density). A decoy credential coming back is an inbound request carrying a field
 * Athena knows was leaked: the existing answer is the phishing antibody's, to isolate the inbound
 * channel (inbound_isolate). No action is added.
 *
 * A sign is one finding per hour it was seen in. The hour is part of the finding's name, so a sign
 * that comes back in another hour is said again, and a sign that nobody read at the time (the
 * computer slept, the server was down) is still said when the watch next reads: it is not dropped
 * for being old. What was said once is not said twice.
 */
export type DoorSign = "decoy" | "framework-agent" | "burst" | "honeytoken";
export const DOOR_SIGNS: DoorSign[] = ["honeytoken", "framework-agent", "burst", "decoy"];
/** The length of "the same occurrence". */
export const DOOR_BUCKET_MS = 3_600_000;
/** The record's own horizon. Older than this is history: it stays in the totals of its day and is not told as news. */
const KEEP_MS = 14 * 86_400_000;
/** A record is a few hundred bytes. Anything larger at its path is not one. */
const RECORD_MAX_BYTES = 64 * 1024;

/** `answered`: whether the door answered with a decoy page or a refusal at the time, or only counted (ATHENA_DECOYS=0). */
export type DoorReading = { sign: DoorSign; count: number; last: number; answered: boolean }[];

/** The signs the record holds. Empty when there is no record or it cannot be read. */
export async function readDoorSigns(stateDir: string, now = Date.now()): Promise<DoorReading> {
  try {
    const file = path.join(stateDir, "door-watch.json");
    // The folder can be written by other programs of this account. A pipe at this path would never
    // end and a large file is not a record: only a regular file of a record's size is read.
    const info = await stat(file);
    if (!info.isFile() || info.size > RECORD_MAX_BYTES) return [];
    const json = JSON.parse(await readFile(file, "utf8")) as { signs?: Record<string, { count?: unknown; last?: unknown; answered?: unknown }> };
    const out: DoorReading = [];
    for (const sign of DOOR_SIGNS) {
      const entry = json.signs?.[sign];
      if (!entry || typeof entry.last !== "number" || !Number.isFinite(entry.last)) continue;
      // A time in the future is not a time this record could have written.
      if (entry.last > now + 60_000 || now - entry.last > KEEP_MS) continue;
      out.push({ sign, count: Number.isInteger(entry.count) ? Math.max(1, entry.count as number) : 1, last: entry.last, answered: entry.answered !== false });
    }
    return out;
  } catch {
    return [];
  }
}

/** What happened, per sign. The first two differ with the switch: with ATHENA_DECOYS=0 the door counts and does not answer. */
const FACT: Record<DoorSign, { answered: string; counted: string }> = {
  decoy: {
    answered: "Athena 的门口有人请求了诱饵地址：那些地址 Athena 的页面从来不用，自动探路的程序才会先去试。已经用一张没有用处的假页面慢慢回了它。",
    counted: "Athena 的门口有人请求了诱饵地址：那些地址 Athena 的页面从来不用，自动探路的程序才会先去试。诱饵页面当时关着（ATHENA_DECOYS=0），只记了数。",
  },
  "framework-agent": {
    answered: "带着自动化攻击框架默认用户代理的请求到了 Athena 的门口，已经拒绝。",
    counted: "带着自动化攻击框架默认用户代理的请求到了 Athena 的门口。拒绝当时关着（ATHENA_DECOYS=0），只记了数。",
  },
  burst: {
    answered: "Athena 的门口一分钟里来了上百个不同地址的请求，一半以上是错误：这是程序在逐个试路径的样子。",
    counted: "Athena 的门口一分钟里来了上百个不同地址的请求，一半以上是错误：这是程序在逐个试路径的样子。",
  },
  honeytoken: {
    answered: "诱饵页面里的假凭据被人拿回来用了：有人读过那张假页面，并且在试里面的东西。",
    counted: "诱饵页面里的假凭据被人拿回来用了：有人读过那张假页面，并且在试里面的东西。",
  },
};

/** A time as this machine's clock shows it, for a sign that is not from just now. */
function clock(at: number): string {
  const date = new Date(at);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The sign a door finding is about: the part of its subject before the hour. */
export function doorSignOf(subject: string): DoorSign | null {
  const name = subject.split(":")[0];
  return (DOOR_SIGNS as string[]).includes(name) ? (name as DoorSign) : null;
}

/**
 * Only a decoy credential coming back pauses the calls to outside models. The other three signs can
 * be set off by any web page open in the owner's browser, and must not be a way to keep a hosted
 * model seat switched off.
 */
export function doorHoldsOutbound(subject: string): boolean {
  return doorSignOf(subject) === "honeytoken";
}

/**
 * One finding per kind of sign, the weightiest first. The subject and the signature carry the hour
 * the sign was last seen in. A sign that only counted says so; a sign from more than ten minutes
 * ago says when.
 */
export function decideDoor(reading: DoorReading, now = Date.now()): BreakerDecision[] {
  return DOOR_SIGNS.flatMap((sign) => {
    const seen = reading.find((item) => item.sign === sign);
    if (!seen) return [];
    const hour = Math.floor(seen.last / DOOR_BUCKET_MS);
    const counted = (sign === "decoy" || sign === "framework-agent") && !seen.answered;
    const when = now - seen.last > 10 * 60_000 ? `（最后一次在 ${clock(seen.last)}）` : "";
    return [
      {
        kind: "door" as const,
        slug: sign === "honeytoken" ? ("phish-antibody" as const) : ("antibody-plane" as const),
        policy: sign === "honeytoken" ? ("personalized_from_leak" as const) : ("repetitive_sequence" as const),
        seen: sign === "honeytoken" ? "请求里带着已知是诱饵的凭据" : "门口的请求像机器一样重复",
        fact: `${counted ? FACT[sign].counted : FACT[sign].answered}${when}这台电脑上没有改动任何东西。`,
        subject: `${sign}:${hour}`,
        blockIp: null,
        signature: `door:${sign}:${hour}`,
        counted,
      },
    ];
  });
}
