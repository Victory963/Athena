/**
 * Request limits for Athena's own interface, enforced in front of Next.
 *
 * The countermeasure named for "commands sent straight to the server, past the
 * app" is to limit the number of requests. Athena's routes press a kill switch
 * and call models, so a caller that skips the page and hammers them is bounded
 * here: a sliding one-minute window per caller address and per class.
 *
 *   api        every request under /api/                            600 a minute
 *   write      every state-changing request                         120 a minute
 *   sensitive  the controls: releasing the kill switch, governance,
 *              and the buttons on Athena's own pages                  60 a minute, a lane of its own
 *   (none)     engaging the kill switch, POST /api/kill/on          never counted, never refused
 *
 * The controls are counted apart from the other two on purpose. They are what
 * the owner reaches for when something is going wrong, which is also when the
 * other two allowances are most likely to be used up, so no other traffic can
 * crowd them out. The buttons on Athena's pages are Next server actions, which
 * a browser posts to the page's own path: with a Next-Action header once the
 * page's script has loaded, as a plain form before that or with scripts off.
 * So they are recognised by where they are posted, not by a header: a write to
 * a page path is a button. Next's own development endpoints (/_next/…,
 * /__nextjs…) are not pages and stay ordinary writes.
 *
 * Engaging the kill switch goes one step further. It can only turn the switch
 * on and pressing it twice changes nothing, so there is nothing to bound, and
 * a limit could only ever keep the owner from it. It is never refused.
 *
 * A person using the page stays far below these (the watch poll is three
 * requests a minute). Plain functions, no dependencies, so the self-check can
 * drive them with a fake clock.
 */
const LIMITS = {
  api: { max: 600, windowMs: 60_000 },
  write: { max: 120, windowMs: 60_000 },
  sensitive: { max: 60, windowMs: 60_000 },
};

/** Engaging the kill switch. */
const ENGAGE = /^\/api\/kill\/on\/?$/;
/** The control routes, matched exactly: a made-up path below them counts as an ordinary write. */
const CONTROL = /^\/api\/(kill|governance)\/?$/;
/** Not a page: the interface, and Next's own endpoints. */
const NOT_A_PAGE = /^\/(api\/|_next\/|__next)/;

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Which limits one request counts against. Static files and pages count against none unless they change state. */
function classify(method, pathname) {
  const classes = [];
  const path = String(pathname || "/");
  const write = !SAFE.has(String(method || "GET").toUpperCase());
  if (write && ENGAGE.test(path)) return [];
  // The lane of its own: nothing else is consulted, so nothing else can crowd it out.
  if (write && (CONTROL.test(path) || !NOT_A_PAGE.test(path))) return ["sensitive"];
  if (path.startsWith("/api/")) classes.push("api");
  if (write) classes.push("write");
  return classes;
}

function createLimiter(limits = LIMITS) {
  /** "<caller>|<class>" → ascending timestamps inside the window. */
  const hits = new Map();

  function trimmed(key, windowMs, now) {
    const list = hits.get(key) || [];
    let drop = 0;
    while (drop < list.length && list[drop] <= now - windowMs) drop += 1;
    return drop ? list.slice(drop) : list;
  }

  /**
   * Count one request. It is refused when any of its classes is full, and a
   * refused request is not counted, so a blocked caller recovers as soon as
   * the window moves on.
   */
  function check(method, pathname, caller, now = Date.now()) {
    const classes = classify(method, pathname);
    const who = String(caller || "local");
    const lists = [];
    for (const name of classes) {
      const limit = limits[name];
      const key = `${who}|${name}`;
      const list = trimmed(key, limit.windowMs, now);
      if (list.length >= limit.max) {
        hits.set(key, list);
        return { ok: false, limited: name, retryAfterSec: Math.max(1, Math.ceil((list[0] + limit.windowMs - now) / 1000)) };
      }
      lists.push([key, list]);
    }
    for (const [key, list] of lists) {
      list.push(now);
      hits.set(key, list);
    }
    // Forget callers that have gone quiet, so the table cannot grow without bound.
    if (hits.size > 2000) {
      for (const [key, list] of hits) if (!list.length || list[list.length - 1] <= now - 120_000) hits.delete(key);
    }
    return { ok: true, limited: null, retryAfterSec: 0 };
  }

  return { check, size: () => hits.size };
}

/** One line that says what stands in front of Next, for the response header and the basics check. */
function describeFront(limits = LIMITS) {
  return ["guard", `write=${limits.write.max}/min`, `sensitive=${limits.sensitive.max}/min`, `api=${limits.api.max}/min`, "kill-on=free"].join("; ");
}

module.exports = { LIMITS, classify, createLimiter, describeFront };
