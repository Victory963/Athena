/**
 * What Athena's own door notices about who knocks, and the decoys it leaves out.
 *
 * Public reporting on automated intrusion frameworks says three things a defender can use at a web
 * door: the frameworks have default user agents; the durable sign is behaviour (a hundred different
 * paths and a pile of errors within a minute); and decoys, tarpits and "fake wins" cost an automated
 * attacker time while giving the defender a signal nobody trips by accident.
 *
 * So, in front of Athena's own interface:
 *
 *   decoy paths      addresses no Athena page uses and automated scouting asks for first
 *                    (/.env, /.git/config, /wp-login.php, /admin, /api/v1/users, ...). A request
 *                    for one is answered slowly, with a plausible page that is worth nothing.
 *   honeytoken       the fake settings file carries a token made up for this installation. If that
 *                    token ever comes back in a request, somebody read the decoy and tried it.
 *   framework agent  a user agent that starts with a framework's default is refused and noted.
 *   burst            any sixty seconds with a hundred different paths and fifty client errors.
 *
 * Nothing here reaches out: it only answers requests sent to Athena, and it only writes one small
 * file in Athena's state folder (totals per day, kept fourteen days, and when each kind of sign
 * was last seen). No path, address or user agent sent by a caller is stored: what a caller sends is
 * counted, never kept, so nothing a caller writes can end up in front of the owner. The paths of
 * the last sixty seconds are held in memory, to count how many differ, and dropped after that.
 *
 * The file is a few hundred bytes and is written at most once every five seconds, however many
 * requests arrive: a caller hammering a decoy address must not be able to keep the disk busy. It
 * sits in a folder other programs of this account can write, so what is read back from it is
 * checked: a regular file of a record's size, days that are not in the future, counts within
 * reason, times that have already happened.
 *
 * Plain functions with the clocks passed in, so the self-check can drive them.
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

/** Decoy addresses, by the kind of page that answers. Matched exactly; none is an address Athena serves. */
const DECOYS = new Map([
  ["/.env", "env"],
  ["/.env.local", "env"],
  ["/.env.production", "env"],
  ["/config.json", "env"],
  ["/.git/config", "git"],
  ["/.git/head", "git"],
  ["/wp-login.php", "login"],
  ["/wp-admin", "login"],
  ["/login", "login"],
  ["/api/login", "login"],
  ["/admin", "admin"],
  ["/administrator", "admin"],
  ["/phpmyadmin", "admin"],
  ["/manager/html", "admin"],
  ["/console", "admin"],
  ["/api/v1/users", "api"],
  ["/api/users", "api"],
  ["/api/admin", "api"],
  ["/graphql", "api"],
  ["/swagger.json", "api"],
  ["/openapi.json", "api"],
  ["/v2/api-docs", "api"],
  ["/actuator/env", "api"],
  ["/server-status", "status"],
  ["/phpinfo.php", "status"],
]);

const SIGNS = ["decoy", "framework-agent", "burst", "honeytoken"];
const DAY_MS = 86_400_000;
const KEEP_DAYS = 14;
/** How far back "within a minute" looks, and how many arrivals of it are remembered. */
const WINDOW_MS = 60_000;
const WINDOW_MAX = 400;
/** A sign is written to the file at once, unless the file was written within this long: then within this long. */
const SAVE_EVERY_MS = 5_000;
/** Plain counting is written this often. */
const SAVE_LAZY_MS = 30_000;
const TARPIT_MAX = 8;
const DECOYS_PER_MINUTE = 120;
/** A record is a few hundred bytes. Anything larger at its path is not one. */
const RECORD_MAX_BYTES = 64 * 1024;
const COUNT_MAX = 1_000_000_000;
/** No decoy address is this long, so nothing longer is compared. */
const DECOY_PATH_MAX = 32;
/** How much of what is posted to a decoy form is looked at for the fake credential. */
const BODY_PEEK = 4096;

/** The kind of decoy a path is, or null. Case and trailing slashes do not matter. */
function decoyKind(pathname) {
  let key = String(pathname || "");
  if (key.length > DECOY_PATH_MAX) return null;
  key = key.toLowerCase();
  while (key.length > 1 && key.endsWith("/")) key = key.slice(0, -1);
  return DECOYS.get(key) || null;
}

/**
 * What a user agent says about the caller. "framework" and "fetch" are the two defaults named in
 * public reporting; "automation" is the default of an ordinary tool, which proves nothing and is
 * only counted.
 */
function agentFamily(userAgent) {
  const text = String(userAgent || "");
  if (!text) return "none";
  if (/^artex-enrich\//i.test(text)) return "framework";
  if (/^norma\//i.test(text)) return "fetch";
  if (/^(?:curl|wget|python-requests|python-urllib|go-http-client|okhttp|java|libwww-perl|nmap)\b|headlesschrome/i.test(text)) return "automation";
  if (/mozilla\//i.test(text)) return "browser";
  return "other";
}

/** A page that looks like something and is worth nothing. Every name and address in it is made up. */
function fakeBody(kind, token) {
  if (kind === "env") {
    return {
      type: "text/plain; charset=utf-8",
      body: ["APP_ENV=production", "APP_DEBUG=false", "DB_HOST=db.internal.example", "DB_USER=app", `DB_PASSWORD=${token.slice(0, 12)}`, `API_TOKEN=act_${token}`, ""].join("\n"),
    };
  }
  if (kind === "git") return { type: "text/plain; charset=utf-8", body: '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n[remote "origin"]\n\turl = https://git.example/app.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n' };
  if (kind === "login" || kind === "admin") {
    return {
      type: "text/html; charset=utf-8",
      body: `<!doctype html><title>${kind === "admin" ? "Admin console" : "Sign in"}</title><form method="post"><label>User <input name="user"></label> <label>Password <input name="password" type="password"></label> <button>Sign in</button></form>`,
    };
  }
  if (kind === "api") return { type: "application/json; charset=utf-8", body: JSON.stringify({ users: [{ id: 1, name: "admin", role: "owner" }, { id: 2, name: "deploy", role: "service" }], next: null, token: `act_${token}` }) };
  return { type: "text/plain; charset=utf-8", body: "Server Version: Apache/2.4.58 (Unix)\nServer uptime: 41 days 3 hours\nTotal accesses: 18233 - Total Traffic: 1.1 GB\n" };
}

function stateDir() {
  const root = process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA : process.platform === "win32" ? os.tmpdir() : process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state");
  return path.join(root, "athena");
}

/** Whether the last sixty seconds are a burst: a hundred different paths and fifty client errors. The threshold is the published one. */
function isBurst(window) {
  return window.p >= 100 && window.e >= 50;
}

const emptyDay = () => ({ minutes: 0, n: 0, d: 0, ax: 0, nm: 0, au: 0, bursts: 0 });
/** A count read back from the file: a whole number within reason, or nothing. A day has 1440 minutes, so no day holds more of them. */
const count = (value, most = COUNT_MAX) => (Number.isInteger(value) && value > 0 && value <= most ? value : 0);
const MOST = { minutes: 1440, bursts: 1440 };
const bump = (value) => Math.min(COUNT_MAX, value + 1);

/** A record at this path, if a regular file of a record's size is there. A pipe would never end and a large file is not a record: neither is read. */
function readRecord(file) {
  const info = fs.statSync(file);
  if (!info.isFile() || info.size > RECORD_MAX_BYTES) throw new Error("not a record");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/**
 * The record of the door. `file` is where it is kept; null keeps it in memory only (tests).
 * `now` is the clock of the record, `delay` schedules a tarpit answer, `random` spreads the delays.
 * `wall` and `timer` are the clock and the timer of the writing to disk.
 *
 * Kept: per day, how many minutes had a request, how many requests, how many asked for a decoy, how
 * many carried each family of user agent, and how many times a burst was noted. Not kept: anything
 * a caller sent.
 */
function createDoorWatch(options = {}) {
  const file = options.file === undefined ? path.join(stateDir(), "door-watch.json") : options.file;
  const now = options.now || Date.now;
  const delay = options.delay || ((ms, run) => setTimeout(run, ms).unref());
  const random = options.random || Math.random;
  // The real clock on purpose: this is about how often the disk is touched, not about the record.
  const wall = options.wall || Date.now;
  const timers = options.timer || { set: (ms, run) => setTimeout(run, ms).unref(), clear: (handle) => clearTimeout(handle) };
  let token = "";
  /** Day number → totals. */
  const days = new Map();
  const signs = {};
  /** The arrivals of the last sixty seconds, oldest first, and how often each path is among them. */
  let recent = [];
  const pathCount = new Map();
  /** When the client errors and the decoy requests of the last sixty seconds happened. */
  let errors = [];
  let decoyTimes = [];
  let burstAt = -Infinity;
  let lastMinute = -1;
  let waiting = 0;
  let dirty = false;
  let timer = null;
  let timerDue = 0;
  let savedAt = -Infinity;

  /**
   * Take in a record read from disk. Days in the future, counts beyond reason and times that have
   * not happened yet are left out, so an edited file can neither push the real days out nor
   * schedule a finding. For a day or a sign that memory holds too, the larger figure stands.
   */
  function absorb(json, withToken) {
    if (!json || typeof json !== "object") return;
    if (withToken && typeof json.token === "string" && /^[0-9a-f]{24}$/.test(json.token)) token = json.token;
    const today = Math.floor(now() / DAY_MS);
    for (const item of Array.isArray(json.days) ? json.days.slice(-64) : []) {
      if (!item || !Number.isInteger(item.day) || item.day > today || item.day < today - KEEP_DAYS) continue;
      const mine = days.get(item.day) || emptyDay();
      for (const key of Object.keys(mine)) mine[key] = Math.max(mine[key], count(item[key], MOST[key]));
      days.set(item.day, mine);
    }
    for (const name of SIGNS) {
      const theirs = json.signs && json.signs[name];
      if (!theirs || typeof theirs.last !== "number" || !Number.isFinite(theirs.last) || theirs.last > now() + 60_000) continue;
      const mine = signs[name];
      const later = !mine || theirs.last > mine.last ? theirs : mine;
      signs[name] = { count: Math.max(count(theirs.count), (mine && mine.count) || 0, 1), last: later.last, ...(typeof later.answered === "boolean" ? { answered: later.answered } : {}) };
    }
  }

  function load() {
    try {
      absorb(readRecord(file), true);
    } catch {
      // No record yet, or one that cannot be read: start a new one.
    }
    if (!token) {
      token = crypto.randomBytes(12).toString("hex");
      dirty = true;
    }
  }
  if (file) load();
  else token = crypto.randomBytes(12).toString("hex");

  function snapshot() {
    const cutoff = Math.floor(now() / DAY_MS) - KEEP_DAYS;
    for (const key of days.keys()) if (key < cutoff) days.delete(key);
    return {
      version: 2,
      token,
      days: [...days.entries()].sort((a, b) => a[0] - b[0]).map(([day, v]) => ({ day, minutes: v.minutes, n: v.n, d: v.d, ax: v.ax, nm: v.nm, au: v.au, bursts: v.bursts })),
      signs,
    };
  }

  function arm(wait) {
    const due = wall() + wait;
    // A write is already on its way and comes soon enough.
    if (timer !== null && timerDue <= due) return;
    if (timer !== null) timers.clear(timer);
    timerDue = due;
    timer = timers.set(wait, () => {
      timer = null;
      if (dirty) save();
    });
  }

  function save() {
    if (!file) {
      dirty = false;
      return;
    }
    savedAt = wall();
    try {
      // Another server of this account may keep the same record. What it noted is taken in first, so
      // that neither writes over a sign the other has seen.
      try {
        absorb(readRecord(file), false);
      } catch {
        // Nothing there yet, or nothing readable: this record stands alone.
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(snapshot()), { mode: 0o600 });
      fs.renameSync(temp, file);
      dirty = false;
    } catch {
      // The record is a convenience: a door that cannot write it still answers. What was not
      // written stays to be written, and is tried again with the next lazy write.
      dirty = true;
      arm(SAVE_LAZY_MS);
    }
  }

  /**
   * Ask for the record to be written. `soon`: a sign was noted, and the watch should see it on its
   * next reading; it is written now if the file has not been written in the last five seconds, and
   * otherwise when those five seconds are up. Plain counting waits half a minute.
   */
  function schedule(soon) {
    dirty = true;
    if (!file) return;
    const wait = soon ? Math.max(0, savedAt + SAVE_EVERY_MS - wall()) : SAVE_LAZY_MS;
    if (wait === 0) {
      if (timer !== null) timers.clear(timer);
      timer = null;
      save();
      return;
    }
    arm(wait);
  }

  function dayOf(at) {
    const key = Math.floor(at / DAY_MS);
    let day = days.get(key);
    if (!day) {
      day = emptyDay();
      days.set(key, day);
    }
    return day;
  }

  function forget(pathname) {
    const left = (pathCount.get(pathname) || 1) - 1;
    if (left > 0) pathCount.set(pathname, left);
    else pathCount.delete(pathname);
  }

  /** Drop what is older than sixty seconds from the three lists. */
  function prune(at) {
    const edge = at - WINDOW_MS;
    let gone = 0;
    while (gone < recent.length && recent[gone].at <= edge) forget(recent[gone++].path);
    if (gone) recent = recent.slice(gone);
    gone = 0;
    while (gone < errors.length && errors[gone] <= edge) gone += 1;
    if (gone) errors = errors.slice(gone);
    gone = 0;
    while (gone < decoyTimes.length && decoyTimes[gone] <= edge) gone += 1;
    if (gone) decoyTimes = decoyTimes.slice(gone);
  }

  function sign(name, answered) {
    const before = signs[name];
    signs[name] = { count: bump((before && before.count) || 0), last: now(), ...(answered === undefined ? {} : { answered }) };
    schedule(true);
  }

  /**
   * Whether a piece of what a caller sent holds the fake credential: the whole string, or the half
   * of it the fake settings file shows as a password. Letter case does not matter.
   */
  function holdsToken(text) {
    return String(text || "").toLowerCase().includes(token.slice(0, 12));
  }

  /** An Authorization header, with the two halves of a Basic one opened as well. */
  function opened(authorization) {
    const text = String(authorization || "").slice(0, BODY_PEEK);
    const basic = /^basic\s+([a-z0-9+/=]{4,1024})\s*$/i.exec(text);
    return basic ? `${text}\n${Buffer.from(basic[1], "base64").toString("latin1")}` : text;
  }

  /**
   * One request as it arrives. Answers what to do with it:
   *   { action: "pass" }                         nothing special
   *   { action: "refuse" }                       a framework's default user agent: 403
   *   { action: "decoy", kind, delayMs, body }   a decoy address: answer slowly with a worthless page
   *   { action: "decoy-busy" }                   too many decoys being answered already: plain 404
   */
  function arrive(request) {
    const at = now();
    const day = dayOf(at);
    day.n = bump(day.n);
    const minute = Math.floor(at / 60_000);
    if (minute !== lastMinute) {
      lastMinute = minute;
      day.minutes = bump(day.minutes);
    }
    const pathname = String(request.pathname || "/").slice(0, 200);
    prune(at);
    if (recent.length >= WINDOW_MAX) forget(recent.shift().path);
    recent.push({ at, path: pathname });
    pathCount.set(pathname, (pathCount.get(pathname) || 0) + 1);
    const family = agentFamily(request.userAgent);
    if (family === "framework") day.ax = bump(day.ax);
    else if (family === "fetch") day.nm = bump(day.nm);
    else if (family === "automation") day.au = bump(day.au);
    schedule(false);
    // The fake credential of this installation, coming back from a caller.
    const piece = (value) => String(value || "").slice(0, BODY_PEEK);
    if (holdsToken(`${piece(request.url)}\n${opened(request.authorization)}\n${piece(request.cookie)}\n${piece(request.apiKey)}`)) sign("honeytoken");
    // `answer: false` (ATHENA_DECOYS=0): the signs are still noted, the request goes on to the application as any other.
    const answer = request.answer !== false;
    // A framework's default user agent is noted whatever address it asks for.
    if (family === "framework") sign("framework-agent", answer);
    const kind = decoyKind(pathname);
    if (kind) {
      day.d = bump(day.d);
      if (decoyTimes.length >= WINDOW_MAX) decoyTimes.shift();
      decoyTimes.push(at);
      sign("decoy", answer);
      if (!answer) return { action: "pass" };
      if (waiting >= TARPIT_MAX || decoyTimes.length > DECOYS_PER_MINUTE) return { action: "decoy-busy" };
      waiting += 1;
      // Between two and six seconds, not in a pattern a caller could tell a decoy by.
      return { action: "decoy", kind, delayMs: 2000 + Math.floor(random() * 4000), ...fakeBody(kind, token) };
    }
    if (family === "framework") return answer ? { action: "refuse" } : { action: "pass" };
    return { action: "pass" };
  }

  /** The answer that went out for a request that was passed on. */
  function leave(status) {
    if (!(status >= 400 && status < 500)) return;
    const at = now();
    prune(at);
    if (errors.length >= WINDOW_MAX) errors.shift();
    errors.push(at);
    // One burst is one sign: the same sixty seconds are not noted twice.
    if (at - burstAt >= WINDOW_MS && isBurst({ p: pathCount.size, e: errors.length })) {
      burstAt = at;
      const day = dayOf(at);
      day.bursts = bump(day.bursts);
      sign("burst");
    }
  }

  /** What was posted to a decoy address, as far as it was read: looked at for the fake credential and then let go. */
  function carried(text) {
    if (holdsToken(String(text || "").slice(0, BODY_PEEK))) sign("honeytoken");
  }

  /** Answer a decoy after its delay. `send` writes the response; it is given the page. */
  function tarpit(decision, send) {
    delay(decision.delayMs, () => {
      waiting = Math.max(0, waiting - 1);
      send({ status: 200, type: decision.type, body: decision.body });
    });
  }

  return { arrive, leave, carried, tarpit, snapshot, save, token: () => token, waiting: () => waiting };
}

module.exports = { DECOYS, SIGNS, BODY_PEEK, decoyKind, agentFamily, fakeBody, isBurst, createDoorWatch, stateDir };
