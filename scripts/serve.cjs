#!/usr/bin/env node
/**
 * `npm run dev` / `npm start`. Runs Next behind a loopback Host guard that
 * every request and every websocket upgrade passes through first.
 *
 * Why a guard here as well as in src/middleware.ts: in development, Next serves
 * its own internal endpoints (the hot reloader, /__nextjs_source-map,
 * /__nextjs_launch-editor) ahead of the app's middleware, so the middleware's
 * loopback Host check never saw them. A page whose DNS name is re-pointed at
 * 127.0.0.1 could reach those endpoints with its own Host header. This front
 * guard refuses a non-loopback Host before Next handles the request at all, so
 * the development endpoints are covered too. The address is loopback by
 * default; ATHENA_ALLOWED_HOSTS lists any other names the owner permits, the
 * same list src/lib/os/request-guard.ts uses.
 *
 * Two more things happen here because this is the one door every request uses:
 * request limits (scripts/rate-limit.cjs; a caller over the limit gets 429),
 * and a watch that does not depend on a page being open: once a minute the
 * server asks its own watch endpoint for a reading, so the breaker, the canary
 * files and the coverage record keep going with no window on screen.
 * ATHENA_HEADLESS_WATCH=0 turns that off.
 *
 * And one more: the door keeps count of who knocks (scripts/door-watch.cjs). A request for one of
 * a few decoy addresses that no Athena page uses is answered slowly with a worthless page, a caller
 * with the default user agent of an automated intrusion framework is refused, and both are noted for
 * the watch. ATHENA_DECOYS=0 (in `.env` or in the shell) keeps the counting and the notes and turns
 * the decoy pages and the refusal off.
 *
 * `dev` is for changing the code. Next's development server keeps debugging records for every
 * request and its memory only grows (about 0.4 MB for each reading of the watch, measured), so a
 * server left running in that mode stops by itself after some days. For everyday use the owner
 * runs `npm run serve`: a production build, then `start`.
 *
 * No shell and no npx, so it behaves the same on Windows, macOS and Linux.
 */
const crypto = require("crypto");
const http = require("http");
const path = require("path");
const next = require("next");
const { launchConfig } = require("../electron/launch-config.cjs");
const { createLimiter, describeFront } = require("./rate-limit.cjs");
const { createDoorWatch, BODY_PEEK } = require("./door-watch.cjs");

// Kept in step with LOOPBACK_HOST in src/lib/os/request-guard.ts.
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

function hostAllowed(raw) {
  const host = String(raw ?? "").trim().toLowerCase();
  if (!host) return false;
  if (LOOPBACK_HOST.test(host)) return true;
  const extra = String(process.env.ATHENA_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(host);
}

const mode = process.argv[2] === "start" ? "start" : "dev";
const config = launchConfig();
const root = path.join(__dirname, "..");

/**
 * Marks the server's own watch request. A flood of writes fills the write limit; without this
 * the flood would also push the watch out, which is exactly when the watch matters. The value
 * is random per process and never leaves it, so nothing else can claim the exemption.
 */
const INTERNAL_HEADER = "x-athena-internal";
const INTERNAL_TOKEN = crypto.randomBytes(24).toString("hex");

function isInternal(req) {
  const given = Buffer.from(String(req.headers[INTERNAL_HEADER] ?? ""));
  const wanted = Buffer.from(INTERNAL_TOKEN);
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * The same cross-site test src/lib/os/request-guard.ts applies inside the app, made here first
 * for one reason: the limiter must not count what the guard is going to refuse. Otherwise any
 * web page the owner visits could spend the owner's allowance with requests that never get in,
 * and Athena's own page would be the one that receives 429.
 * A browser marks a request from another site or another port; a local tool sends neither header.
 */
function isCrossSite(req) {
  const site = String(req.headers["sec-fetch-site"] ?? "").toLowerCase();
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin) {
    try {
      return new URL(origin).host.toLowerCase() !== String(req.headers.host ?? "").trim().toLowerCase();
    } catch {
      return true;
    }
  }
  return false;
}

/**
 * The path of a request, as the application behind will see it. A request target can be written as
 * a whole address ("GET http://host/api/status"), with doubled slashes, with dot segments or with
 * percent-escapes; read as text, each of those would miss the "/api/" test below and reach the
 * application uncounted. Null: not a target that can be read.
 */
function pathOf(target) {
  const raw = String(target || "/");
  try {
    const url = raw.startsWith("/") ? new URL(raw.replace(/^\/+/, "/"), "http://local") : new URL(raw);
    const plain = url.pathname.replace(/\/{2,}/g, "/");
    try {
      return decodeURIComponent(plain);
    } catch {
      return plain;
    }
  } catch {
    return null;
  }
}

/** Refused at the door, uncounted: a cross-site call to the interface, or a cross-site write anywhere. */
function refusedCrossSite(req, pathname) {
  if (!isCrossSite(req)) return false;
  return pathname.startsWith("/api/") || !SAFE_METHODS.has(String(req.method || "GET").toUpperCase());
}

/**
 * One name for every loopback caller. 127.0.0.1, ::1 and ::ffff:127.0.0.1 are the same local
 * machine; counting them apart would hand a local caller three allowances.
 */
function callerKey(address) {
  const text = String(address ?? "").toLowerCase().replace(/^::ffff:/, "");
  return text === "::1" || text.startsWith("127.") || text === "" ? "loopback" : text;
}

/** Ask our own watch endpoint for one reading. Loopback only; the answer is not needed here. */
function headlessWatch() {
  const wildcard = config.host === "0.0.0.0" || config.host === "::";
  const request = http.request(
    {
      host: wildcard ? "127.0.0.1" : config.host,
      port: config.port,
      path: "/api/bot",
      method: "POST",
      timeout: 30_000,
      // The guard accepts loopback names only, whatever address the server is bound to.
      headers: { host: `127.0.0.1:${config.port}`, "content-type": "application/json", [INTERNAL_HEADER]: INTERNAL_TOKEN },
    },
    (response) => response.resume(),
  );
  request.on("error", () => undefined);
  request.on("timeout", () => request.destroy());
  request.end(JSON.stringify({ watch: true, headless: true }));
}

/**
 * The one door, as a function of its parts: the application behind it, the limiter, the door watch
 * and the switch for the decoys. It is built this way so that the self-check can drive it with
 * stand-ins, without a browser and without the application.
 *
 * `answers` is asked on every request, not once at start: Next loads `.env` into the process while
 * it prepares, after this file has begun, and a switch read too early would miss what `.env` says.
 * `internalOf` says whether a request is the server's own watch (the self-check passes a stand-in).
 */
function createHandler({ handle, limiter, door, front, answers, internalOf = isInternal }) {
  return (req, res) => {
    if (!hostAllowed(req.headers.host)) {
      res.statusCode = 403;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "这个地址不是本机回环名。Athena 只接受发往 127.0.0.1 或 localhost 的请求。" }));
      return;
    }
    // Said on every answer from here on, refusals included: the terminal check asks the front
    // who it is, and a 429 to that question must not read as "there is no front".
    res.setHeader("x-athena-front", front);
    const pathname = pathOf(req.url);
    if (pathname === null) {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      res.end("bad request target\n");
      return;
    }
    if (refusedCrossSite(req, pathname)) {
      res.statusCode = 403;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "这个请求来自别的站点或别的端口上的页面。Athena 的接口只给它自己的页面用。" }));
      return;
    }
    const internal = internalOf(req);
    // The app never sees this header, whoever sent it.
    delete req.headers[INTERNAL_HEADER];
    if (!internal) {
      // Who knocks: counted for every request, before the limiter, so that a caller working through
      // decoy addresses neither spends the owner's allowance nor hides behind it.
      const noticed = door.arrive({ pathname, url: req.url, userAgent: req.headers["user-agent"], authorization: req.headers.authorization, cookie: req.headers.cookie, apiKey: req.headers["x-api-key"], answer: answers() });
      if (noticed.action !== "pass") {
        // The page that answers must not say whose door this is.
        if (noticed.action !== "refuse") res.removeHeader("x-athena-front");
        // Whatever is still being sent when the answer has gone out is not waited for.
        res.on("finish", () => {
          if (!req.complete) req.destroy();
        });
      }
      if (noticed.action === "decoy") {
        // What is posted to a decoy form is looked at for the fake credential, as far as a form is
        // long, and the rest is let go as it arrives.
        let peeked = "";
        let seen = 0;
        req.on("data", (chunk) => {
          if (seen < BODY_PEEK) peeked += chunk.toString("latin1", 0, BODY_PEEK - seen);
          seen += chunk.length;
        });
        req.on("error", () => undefined);
        door.tarpit(noticed, (page) => {
          if (peeked) door.carried(peeked);
          if (res.writableEnded || res.destroyed) return;
          // "nosniff": a page in a browser must not be able to load the fake settings file as a script and read the credential out of it.
          res.writeHead(page.status, { "content-type": page.type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
          res.end(page.body);
        });
        return;
      }
      if (noticed.action === "decoy-busy") {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not found\n");
        return;
      }
      if (noticed.action === "refuse") {
        res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "这个请求带着自动化攻击框架默认的用户代理。Athena 不回应它。" }));
        return;
      }
      res.on("finish", () => door.leave(res.statusCode));
    }
    const verdict = internal ? { ok: true } : limiter.check(req.method, pathname, callerKey(req.socket.remoteAddress));
    if (!verdict.ok) {
      res.statusCode = 429;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.setHeader("retry-after", String(verdict.retryAfterSec));
      res.end(JSON.stringify({ error: `请求太密了，超过了每分钟的上限（${verdict.limited}）。${verdict.retryAfterSec} 秒后再试。` }));
      return;
    }
    handle(req, res);
  };
}

function start() {
  process.env.NEXT_TELEMETRY_DISABLED = process.env.NEXT_TELEMETRY_DISABLED ?? "1";
  const limiter = createLimiter();
  const front = describeFront();
  const door = createDoorWatch();
  // The app reads this to report, in the basics check, that the front guard and the limits are in place.
  process.env.ATHENA_FRONT = front;
  process.env.ATHENA_LISTEN_PORT = String(config.port);
  const app = next({ dev: mode === "dev", dir: root, hostname: config.host, port: config.port });
  return app
    .prepare()
    .then(() => {
      // Both handlers must be fetched after prepare().
      const handle = app.getRequestHandler();
      const upgrade = app.getUpgradeHandler();
      const server = http.createServer(createHandler({ handle, limiter, door, front, answers: () => process.env.ATHENA_DECOYS !== "0" }));
      server.on("upgrade", (req, socket, head) => {
        // A websocket is not covered by the browser's cross-origin rules, so the check is made here:
        // only Athena's own page may open one (in development that is Next's reload channel).
        if (!hostAllowed(req.headers.host) || isCrossSite(req)) {
          socket.destroy();
          return;
        }
        upgrade(req, socket, head);
      });
      let watch = null;
      server.listen(config.port, config.host, () => {
        console.log(`Athena (${mode}) → ${config.origin}  [bound to ${config.host}]`);
        // Said here because this is where an owner who types the command is looking. Measured: the
        // development server gains memory with every request and stops after some days of running.
        if (mode === "dev") console.log("开发模式（npm run dev）是改代码时用的：它给每个请求留着调试记录，内存只涨不落，连续跑几天会自己停掉。平时使用请改用 npm run serve。");
        if (process.env.ATHENA_HEADLESS_WATCH !== "0") {
          setTimeout(headlessWatch, 20_000).unref();
          watch = setInterval(headlessWatch, 60_000);
          watch.unref();
        }
      });
      for (const signal of ["SIGINT", "SIGTERM"]) {
        process.on(signal, () => {
          if (watch) clearInterval(watch);
          door.save();
          server.close();
          process.exit(0);
        });
      }
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

// Only start the server when run directly; requiring this file (for example to
// unit-test hostAllowed) must not start anything.
if (require.main === module) start();

module.exports = { hostAllowed, isInternal, isCrossSite, refusedCrossSite, callerKey, pathOf, createHandler, start, INTERNAL_HEADER };
