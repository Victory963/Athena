import { NextResponse, type NextRequest } from "next/server";
import { guardRequest, parseAllowedHosts } from "@/lib/os/request-guard";

/**
 * Runs before every page, server action and API route. See request-guard.ts
 * for what is refused and why. ATHENA_ALLOWED_HOSTS (comma-separated
 * host[:port]) adds names for an owner who deliberately serves Athena under
 * another name; it is empty by default.
 */
export function middleware(request: NextRequest) {
  const length = Number(request.headers.get("content-length") ?? "0");
  const verdict = guardRequest({
    method: request.method,
    path: request.nextUrl.pathname,
    host: request.headers.get("host"),
    origin: request.headers.get("origin"),
    fetchSite: request.headers.get("sec-fetch-site"),
    contentType: request.headers.get("content-type"),
    hasBody: length > 0 || request.headers.has("transfer-encoding"),
    allowedHosts: parseAllowedHosts(process.env.ATHENA_ALLOWED_HOSTS),
  });
  if (verdict.ok) return NextResponse.next();
  return NextResponse.json({ error: verdict.reason }, { status: verdict.status });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
