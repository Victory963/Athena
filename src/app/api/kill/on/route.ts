import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSeeded } from "@/lib/seed";
import { setKill } from "@/lib/os/engine";

export const dynamic = "force-dynamic";

/**
 * Engage the kill switch, and nothing else.
 *
 * This is the one request the front server never counts and never refuses
 * (scripts/rate-limit.cjs). The owner reaches for the kill switch when
 * something is going wrong, which is when every other allowance is most likely
 * used up. The route can only turn the switch on, pressing it twice changes
 * nothing, and releasing it goes through the limited control lane like every
 * other decision.
 *
 * The button in the console header posts a plain form here, so it needs no
 * script and does not wait for a busy page. A browser that navigated here is
 * sent back to the page it came from.
 */
export async function POST(request: Request) {
  await ensureSeeded();
  const system = await prisma.systemState.findUnique({ where: { id: 1 } });
  if (!system?.killSwitch) await setKill(prisma, true);
  if (request.headers.get("sec-fetch-mode") === "navigate" || /text\/html/.test(request.headers.get("accept") ?? "")) {
    return new NextResponse(null, { status: 303, headers: { location: backTo(request) } });
  }
  return NextResponse.json({ killSwitch: true, catalogSize: 15 });
}

/** The path of the page the form was on. Only a page path on this same host is used; anything else goes to the console. */
function backTo(request: Request): string {
  const host = request.headers.get("host") ?? "";
  try {
    const from = new URL(request.headers.get("referer") ?? "");
    if (from.host === host && !from.pathname.startsWith("//") && !from.pathname.startsWith("/api/")) return `${from.pathname}${from.search}`;
  } catch {
    // no usable referer
  }
  return "/os";
}
