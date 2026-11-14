/**
 * Who may talk to Athena's own HTTP surface.
 *
 * Athena is a personal agent on one machine. Its routes press the kill switch,
 * approve governance proposals and read the host, and they have no login. So
 * the only acceptable caller is this machine, addressed by a loopback name,
 * from Athena's own page. Measured before this guard existed: a request with a
 * foreign Origin, a foreign Host, or a form-style body was answered with 200.
 *
 * Three things are refused:
 *   1. a Host that is not a loopback name — a hostile site whose DNS name is
 *      re-pointed at 127.0.0.1 arrives carrying its own name;
 *   2. an /api call that a browser marks as coming from another site or origin
 *      — a page on any other site, or another local app on a different port;
 *   3. an /api write whose body is not JSON — the kind of cross-site post a
 *      browser sends without asking first.
 * A local tool with no browser headers (curl, a script) is still allowed: a
 * process already on the machine is not what this guard is for.
 */
export type GuardInput = {
  method: string;
  path: string;
  host: string | null;
  origin: string | null;
  fetchSite: string | null;
  contentType: string | null;
  hasBody: boolean;
  allowedHosts?: string[];
};

export type GuardVerdict = { ok: true } | { ok: false; status: 403 | 415; reason: string };

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

export function parseAllowedHosts(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function guardRequest(input: GuardInput): GuardVerdict {
  const host = (input.host ?? "").trim().toLowerCase();
  const allowed = LOOPBACK_HOST.test(host) || (input.allowedHosts ?? []).includes(host);
  if (!allowed) return { ok: false, status: 403, reason: "这个地址不是本机回环名。Athena 只接受发往 127.0.0.1 或 localhost 的请求。" };

  if (!input.path.startsWith("/api/")) return { ok: true };

  const site = (input.fetchSite ?? "").toLowerCase();
  if (site && site !== "same-origin" && site !== "none") {
    return { ok: false, status: 403, reason: "这个请求来自别的站点或别的端口上的页面。Athena 的接口只给它自己的页面用。" };
  }
  if (input.origin) {
    let originHost = "";
    try {
      originHost = new URL(input.origin).host.toLowerCase();
    } catch {
      originHost = "";
    }
    if (originHost !== host) {
      return { ok: false, status: 403, reason: "请求的来源和 Athena 自己的地址不一致。" };
    }
  }
  const method = input.method.toUpperCase();
  const write = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  if (write && input.hasBody && !/^application\/json\b/i.test(input.contentType ?? "")) {
    return { ok: false, status: 415, reason: "写入接口只接受 application/json。" };
  }
  return { ok: true };
}
