#!/usr/bin/env node
/**
 * `npm run dev` / `npm start`. Starts Next on the address and port from
 * electron/launch-config.cjs — loopback and 3030 unless ATHENA_HOST /
 * ATHENA_PORT say otherwise. No shell and no npx, so it behaves the same on
 * Windows, macOS and Linux.
 */
const { spawn } = require("child_process");
const path = require("path");
const { launchConfig } = require("../electron/launch-config.cjs");

const mode = process.argv[2] === "start" ? "start" : "dev";
const config = launchConfig();
const root = path.join(__dirname, "..");
const next = path.join(root, "node_modules", "next", "dist", "bin", "next");

console.log(`Athena (${mode}) → ${config.origin}  [bound to ${config.host}]`);
const child = spawn(process.execPath, [next, mode, "-H", config.host, "-p", String(config.port)], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? "1" },
});
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
