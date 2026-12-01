import { lstat, readFile, readdir } from "fs/promises";
import os from "os";
import path from "path";
import { writeAtomic } from "./atomic";
import type { Grade } from "./patch";

/**
 * How much of the last day somebody was actually watching.
 *
 * "EDR and round-the-clock monitoring were partly missing" is one line of the
 * incident the Bank of Japan described. Athena's watch is the breaker poll.
 * Every poll leaves a mark in an hourly slot here, so the question "was the
 * watch running?" is answered from a record instead of an assumption. The
 * marks hold a count per hour and nothing else.
 */
export type Beats = { version: 1; hours: Record<string, number> };

export type Coverage = {
  /** Hours of the last 24 that have at least one reading. */
  hours24: number;
  lastBeatAt: string | null;
  minutesSinceBeat: number | null;
  autostart: boolean | null;
  grade: Grade;
  note: string;
};

const HOUR = 3_600_000;
const KEEP_HOURS = 24 * 8;

async function load(file: string): Promise<Beats> {
  try {
    const json = JSON.parse(await readFile(file, "utf8")) as { hours?: unknown };
    const hours: Record<string, number> = {};
    if (json.hours && typeof json.hours === "object") {
      for (const [key, value] of Object.entries(json.hours as Record<string, unknown>)) {
        if (/^\d{5,8}$/.test(key) && Number.isInteger(value) && (value as number) > 0) hours[key] = value as number;
      }
    }
    return { version: 1, hours };
  } catch {
    return { version: 1, hours: {} };
  }
}

/** Mark one reading. Called by the watch poll. */
export async function noteBeat(file: string, now = Date.now()): Promise<void> {
  const beats = await load(file);
  const slot = Math.floor(now / HOUR);
  beats.hours[String(slot)] = (beats.hours[String(slot)] ?? 0) + 1;
  for (const key of Object.keys(beats.hours)) if (Number(key) < slot - KEEP_HOURS) delete beats.hours[key];
  // The last-beat time keeps minute precision without storing every poll.
  (beats as Beats & { last?: number }).last = now;
  await writeAtomic(file, JSON.stringify(beats));
}

/** Whether Athena is set to start when the owner logs in. Names only; null when it cannot be told. */
export async function hasAutostart(): Promise<boolean | null> {
  const named = (names: string[]) => names.some((name) => /athena/i.test(name));
  try {
    if (process.platform === "win32") {
      const appData = process.env.APPDATA;
      if (!appData) return null;
      return named(await readdir(path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Startup")));
    }
    if (process.platform === "linux") {
      const home = os.homedir();
      const found: string[] = [];
      for (const dir of [path.join(home, ".config", "autostart"), path.join(home, ".config", "systemd", "user")]) {
        found.push(...(await readdir(dir).catch(() => [] as string[])));
      }
      return named(found);
    }
  } catch {
    return null;
  }
  return null;
}

export function gradeCoverage(hours24: number, minutesSinceBeat: number | null): Grade {
  if (minutesSinceBeat == null || hours24 === 0) return "action";
  if (minutesSinceBeat > 10) return "attention";
  return "ok";
}

export async function readCoverage(file: string, now = Date.now()): Promise<Coverage> {
  const exists = await lstat(file).then(() => true).catch(() => false);
  const beats = exists ? await load(file) : { version: 1 as const, hours: {} };
  const slot = Math.floor(now / HOUR);
  let hours24 = 0;
  for (let i = 0; i < 24; i += 1) if (beats.hours[String(slot - i)]) hours24 += 1;
  let last: number | null = null;
  if (exists) {
    try {
      const raw = JSON.parse(await readFile(file, "utf8")) as { last?: unknown };
      if (typeof raw.last === "number" && raw.last <= now + 60_000) last = raw.last;
    } catch {
      last = null;
    }
  }
  const minutesSinceBeat = last == null ? null : Math.max(0, Math.floor((now - last) / 60_000));
  const autostart = await hasAutostart();
  const grade = gradeCoverage(hours24, minutesSinceBeat);
  const start = autostart === false ? "Athena 没有设成开机自启，电脑重启后要手动打开才有值守。" : "";
  const note =
    grade === "action"
      ? `过去 24 小时没有任何值守读数。Athena 没在跑的时候，这台电脑上的变化没有人看。${start}`
      : grade === "attention"
        ? `过去 24 小时里有 ${hours24} 个小时有值守读数，但最近一次读数在 ${minutesSinceBeat} 分钟前：值守现在没在跑。${start}`
        : `值守在跑：过去 24 小时里有 ${hours24} 个小时有读数，最近一次在 ${minutesSinceBeat} 分钟前。${start}`;
  return { hours24, lastBeatAt: last == null ? null : new Date(last).toISOString(), minutesSinceBeat, autostart, grade, note };
}
