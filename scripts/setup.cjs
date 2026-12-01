#!/usr/bin/env node
/**
 * First-time setup: `npm run setup`.
 *
 *   1. creates .env from .env.example when there is no .env yet
 *   2. generates the Prisma client
 *   3. creates the local SQLite database (applies the migration)
 *   4. loads the demo tenants and the closed catalog of fifteen actuators
 *
 * It is safe to run again: an existing .env is left alone, an applied
 * migration is skipped, and seeding does nothing when the ledger exists.
 * No shell and no npx, so it behaves the same on Windows, macOS and Linux.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");

function binOf(pkg, name) {
  const dir = path.join(root, "node_modules", pkg);
  if (!fs.existsSync(path.join(dir, "package.json"))) {
    console.error(`"${pkg}" is not installed. Run "npm install" first, then "npm run setup" again.`);
    process.exit(1);
  }
  const manifest = require(path.join(dir, "package.json"));
  const relative = typeof manifest.bin === "string" ? manifest.bin : manifest.bin[name];
  return path.join(dir, relative);
}

function step(label, file, args) {
  console.log(`\n> ${label}`);
  const result = spawnSync(process.execPath, [file, ...args], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`\n"${label}" failed (exit ${result.status ?? "signal"}). Nothing after it was run.`);
    process.exit(result.status ?? 1);
  }
}

const envFile = path.join(root, ".env");
if (fs.existsSync(envFile)) {
  console.log(".env already exists — left as it is");
} else {
  fs.copyFileSync(path.join(root, ".env.example"), envFile);
  console.log("created .env from .env.example");
}

const prisma = binOf("prisma", "prisma");
step("prisma generate", prisma, ["generate"]);
step("prisma migrate deploy (creates prisma/dev.db)", prisma, ["migrate", "deploy"]);
step("load the demo ledger", binOf("tsx", "tsx"), ["prisma/seed.ts"]);

console.log("\nSetup finished. Start Athena with:  npm run dev");
