const fs = require("fs");
const path = require("path");

const LAUNCH_KEYS = ["ATHENA_PORT", "ATHENA_HOST"];

/**
 * The launch keys from the text of a .env file. Only these two keys are read;
 * everything else in .env (keys included) is left to Next, which loads the
 * file for the app itself.
 */
function readDotEnv(text, keys = LAUNCH_KEYS) {
  const found = {};
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || !keys.includes(match[1])) continue;
    found[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return found;
}

/** process.env first, then the repository's .env, so `ATHENA_PORT=3777` can live in .env. */
function launchEnv() {
  let fromFile = {};
  try {
    fromFile = readDotEnv(fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8"));
  } catch {
    // No .env yet: defaults apply.
  }
  const fromShell = {};
  for (const key of LAUNCH_KEYS) if (process.env[key] !== undefined) fromShell[key] = process.env[key];
  return { ...fromFile, ...fromShell };
}

/**
 * Where Athena listens. One place, used by the desktop shell and by `npm run dev`.
 *
 *   ATHENA_PORT  port to serve on (1024-65535). Default 3030.
 *   ATHENA_HOST  address to bind. Default 127.0.0.1.
 *
 * Both can be set in the shell or in .env; the shell wins.
 *
 * The default is loopback on purpose. Athena's routes press the kill switch
 * and approve governance proposals without a login; `next dev` on its own
 * binds 0.0.0.0, which put that surface on every network interface.
 * Binding anything else is the owner's explicit choice, and the request guard
 * still refuses names that are not listed in ATHENA_ALLOWED_HOSTS.
 */
function launchConfig(env = launchEnv()) {
  const rawPort = Number(env.ATHENA_PORT);
  const port = Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535 ? rawPort : 3030;
  const rawHost = typeof env.ATHENA_HOST === "string" ? env.ATHENA_HOST.trim() : "";
  // The value reaches a command line (through a shell on Windows): plain host characters only.
  const host = /^[A-Za-z0-9.:-]{1,64}$/.test(rawHost) ? rawHost : "127.0.0.1";
  // Athena always talks to itself over loopback, whatever it is bound to.
  const origin = `http://127.0.0.1:${port}`;
  return {
    host,
    port,
    origin,
    home: `${origin}/?shell=app`,
    nextArgs: (mode) => ["next", mode === "start" ? "start" : "dev", "-H", host, "-p", String(port)],
  };
}

/** Decide what is answering on the port from the body of GET /api/status. */
function identify(statusCode, body) {
  if (!statusCode) return "down";
  try {
    const json = JSON.parse(body);
    return json && typeof json.catalogSize === "number" && "killSwitch" in json ? "athena" : "other";
  } catch {
    return "other";
  }
}

module.exports = { launchConfig, identify, readDotEnv };
