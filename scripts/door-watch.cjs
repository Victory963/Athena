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
 *   burst            a minute with a hundred different paths and fifty client errors is noted.
 *
 * Nothing here reaches out: it only answers requests sent to Athena, and it only writes one small
 * file in Athena's state folder (counts per minute, kept fourteen days, and when each kind of sign
 * was last seen). No path, address or user agent sent by a caller is stored: what a caller sends is
 * counted, never kept, so nothing a caller writes can end up in front of the owner.
 *
 * Plain functions with the clock passed in, so the self-check can drive them.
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

const SIGNS = ["decoy", "framework-agent", "fetch-agent", "burst", "honeytoken"];
const KEEP_MINUTES = 14 * 24 * 60;
const PATHS_PER_MINUTE = 200;
const TARPIT_MAX = 8;
const DECOYS_PER_MINUTE = 120;

/** The kind of decoy a path is, or null. Case and a trailing slash do not matter. */
function decoyKind(pathname) {
  const key = String(pathname || "").toLowerCase().replace(/\/+$/, "");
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

/** Whether a minute is a burst: a hundred different paths and fifty client errors. The threshold is the published one. */
function isBurst(minute) {
  return minute.p >= 100 && minute.e >= 50;
}

/**
 * The record of the door. `file` is where it is kept; null keeps it in memory only (tests).
 * `now` is the clock, `delay` schedules a tarpit answer.
 */
function createDoorWatch(options = {}) {
  const file = options.file === undefined ? path.join(stateDir(), "door-watch.json") : options.file;
  const now = options.now || Date.now;
  const delay = options.delay || ((ms, run) => setTimeout(run, ms).unref());
  let token = "";
  /** minute → counts. `paths` is held only while the minute is open. */
  const minutes = new Map();
  const signs = {};
  let waiting = 0;
  let dirty = false;
  let timer = null;

  function load() {
    try {
      const json = JSON.parse(fs.readFileSync(file, "utf8"));
      if (typeof json.token === "string" && /^[0-9a-f]{24}$/.test(json.token)) token = json.token;
      for (const item of Array.isArray(json.minutes) ? json.minutes.slice(-KEEP_MINUTES) : []) {
        if (item && Number.isInteger(item.m)) minutes.set(item.m, { n: item.n | 0, p: item.p | 0, e: item.e | 0, d: item.d | 0, ax: item.ax | 0, nm: item.nm | 0, au: item.au | 0, paths: null });
      }
      for (const name of SIGNS) {
        const sign = json.signs && json.signs[name];
        if (sign && Number.isFinite(sign.last)) signs[name] = { count: sign.count | 0, last: sign.last };
      }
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
    const cutoff = Math.floor(now() / 60_000) - KEEP_MINUTES;
    for (const key of minutes.keys()) if (key < cutoff) minutes.delete(key);
    return {
      version: 1,
      token,
      minutes: [...minutes.entries()].sort((a, b) => a[0] - b[0]).map(([m, v]) => ({ m, n: v.n, p: v.p, e: v.e, d: v.d, ax: v.ax, nm: v.nm, au: v.au })),
      signs,
    };
  }

  function save() {
    dirty = false;
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(snapshot()), { mode: 0o600 });
      fs.renameSync(temp, file);
    } catch {
      // The record is a convenience: a door that cannot write it still answers.
    }
  }

  function schedule(soon) {
    dirty = true;
    if (!file) return;
    if (soon) {
      if (timer) clearTimeout(timer);
      timer = null;
      save();
      return;
    }
    if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        if (dirty) save();
      }, 30_000);
      timer.unref();
    }
  }

  function minuteOf(at) {
    const key = Math.floor(at / 60_000);
    let minute = minutes.get(key);
    if (!minute) {
      minute = { n: 0, p: 0, e: 0, d: 0, ax: 0, nm: 0, au: 0, paths: new Set(), burst: false };
      minutes.set(key, minute);
      // Earlier minutes are closed: their path sets are no longer needed.
      for (const [other, value] of minutes) if (other !== key && value.paths) value.paths = null;
    }
    if (!minute.paths) minute.paths = new Set();
    return minute;
  }

  function sign(name) {
    const at = now();
    signs[name] = { count: ((signs[name] && signs[name].count) || 0) + 1, last: at };
    schedule(true);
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
    const minute = minuteOf(at);
    minute.n += 1;
    const pathname = String(request.pathname || "/");
    if (minute.paths.size < PATHS_PER_MINUTE) minute.paths.add(pathname.length > 200 ? pathname.slice(0, 200) : pathname);
    minute.p = Math.max(minute.p, minute.paths.size);
    const family = agentFamily(request.userAgent);
    if (family === "framework") minute.ax += 1;
    else if (family === "fetch") minute.nm += 1;
    else if (family === "automation") minute.au += 1;
    schedule(false);
    // The token of this installation's decoy, coming back from a caller.
    const carried = `${request.url || ""}\n${request.authorization || ""}\n${request.cookie || ""}\n${request.apiKey || ""}`;
    if (token && carried.includes(token)) sign("honeytoken");
    // `answer: false` (ATHENA_DECOYS=0): the sign is still noted, the request goes on to the application as any other.
    const answer = request.answer !== false;
    const kind = decoyKind(pathname);
    if (kind) {
      minute.d += 1;
      sign("decoy");
      if (!answer) return { action: "pass" };
      if (waiting >= TARPIT_MAX || minute.d > DECOYS_PER_MINUTE) return { action: "decoy-busy" };
      waiting += 1;
      return { action: "decoy", kind, delayMs: 2000 + ((minute.d * 733) % 4000), ...fakeBody(kind, token) };
    }
    if (family === "framework") {
      sign("framework-agent");
      return answer ? { action: "refuse" } : { action: "pass" };
    }
    if (family === "fetch") sign("fetch-agent");
    return { action: "pass" };
  }

  /** The answer that went out for a request that was passed on. */
  function leave(status) {
    const minute = minuteOf(now());
    if (status >= 400 && status < 500) {
      minute.e += 1;
      if (!minute.burst && isBurst(minute)) {
        minute.burst = true;
        sign("burst");
      }
    }
  }

  /** Answer a decoy after its delay. `send` writes the response; it is given the page. */
  function tarpit(decision, send) {
    delay(decision.delayMs, () => {
      waiting = Math.max(0, waiting - 1);
      send({ status: 200, type: decision.type, body: decision.body });
    });
  }

  return { arrive, leave, tarpit, snapshot, save, token: () => token, waiting: () => waiting };
}

module.exports = { DECOYS, SIGNS, decoyKind, agentFamily, fakeBody, isBurst, createDoorWatch, stateDir };
