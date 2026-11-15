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
 * No shell and no npx, so it behaves the same on Windows, macOS and Linux.
 */
const http = require("http");
const path = require("path");
const next = require("next");
const { launchConfig } = require("../electron/launch-config.cjs");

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

function start() {
  process.env.NEXT_TELEMETRY_DISABLED = process.env.NEXT_TELEMETRY_DISABLED ?? "1";
  const app = next({ dev: mode === "dev", dir: root, hostname: config.host, port: config.port });
  return app
    .prepare()
    .then(() => {
      // Both handlers must be fetched after prepare().
      const handle = app.getRequestHandler();
      const upgrade = app.getUpgradeHandler();
      const server = http.createServer((req, res) => {
        if (!hostAllowed(req.headers.host)) {
          res.statusCode = 403;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "这个地址不是本机回环名。Athena 只接受发往 127.0.0.1 或 localhost 的请求。" }));
          return;
        }
        handle(req, res);
      });
      server.on("upgrade", (req, socket, head) => {
        if (!hostAllowed(req.headers.host)) {
          socket.destroy();
          return;
        }
        upgrade(req, socket, head);
      });
      server.listen(config.port, config.host, () => {
        console.log(`Athena (${mode}) → ${config.origin}  [bound to ${config.host}]`);
      });
      for (const signal of ["SIGINT", "SIGTERM"]) {
        process.on(signal, () => {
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

module.exports = { hostAllowed, start };
