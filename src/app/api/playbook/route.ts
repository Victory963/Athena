import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSeeded } from "@/lib/seed";
import { PLAYBOOKS, listSessions, loadSession, runPlaybook, type PlaybookName } from "@/lib/os/playbook";
import { REPORT_MAX_CHARS } from "@/lib/os/playbook/threat-intel";

export const dynamic = "force-dynamic";

/** A report is text. Four bytes a character is the most UTF-8 takes, and that is where reading stops. */
const BODY_MAX = REPORT_MAX_CHARS * 4 + 4096;

async function readBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > BODY_MAX) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The runs so far, or one of them with its reports. Read only. */
export async function GET(request: Request) {
  await ensureSeeded();
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    const session = await loadSession(prisma, id);
    if (!session) return NextResponse.json({ error: "没有这个编号的会话。" }, { status: 404 });
    return NextResponse.json({ ...session, glance: JSON.parse(session.glance), steps: session.steps.map((step) => ({ station: step.station, status: step.status, report: step.report })) });
  }
  return NextResponse.json({ playbooks: PLAYBOOKS, sessions: (await listSessions(prisma)).map((row) => ({ ...row, glance: JSON.parse(row.glance) })) });
}

/**
 * Start a playbook. The body is `{ playbook, text, title }`; `text` is the report itself. Athena
 * does not take an address in its place: it fetches nothing.
 */
export async function POST(request: Request) {
  await ensureSeeded();
  const raw = await readBody(request);
  if (raw == null) return NextResponse.json({ error: `报告太长了。最多 ${REPORT_MAX_CHARS} 个字符。` }, { status: 413 });
  let body: { playbook?: unknown; text?: unknown; title?: unknown };
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return NextResponse.json({ error: "请求不是 JSON。" }, { status: 400 });
  }
  const name = typeof body.playbook === "string" ? body.playbook : "protect-against-a-threat";
  const playbook = PLAYBOOKS.find((item) => item.name === name);
  if (!playbook) return NextResponse.json({ error: `没有叫 ${String(name).slice(0, 60)} 的剧本。` }, { status: 400 });
  const text = typeof body.text === "string" ? body.text : "";
  if (playbook.needsReport && text.trim().length < 80) return NextResponse.json({ error: "这个剧本要一份威胁报告的正文（至少几句话）。把文章的文字贴进来；Athena 不去取网址。" }, { status: 400 });
  const port = Number(process.env.ATHENA_LISTEN_PORT);
  try {
    const result = await runPlaybook({ prisma, name: playbook.name as PlaybookName, text, title: typeof body.title === "string" ? body.title.slice(0, 160) : undefined, athenaPort: Number.isInteger(port) ? port : null });
    return NextResponse.json({ id: result.id, playbook: result.playbook, title: result.title, status: result.status, verdict: result.verdict, glance: result.glance, proposalMade: result.proposalMade });
  } catch (error) {
    // What went wrong is for the owner's terminal; the answer does not carry file paths or queries.
    console.error("[playbook]", error);
    return NextResponse.json({ error: "剧本没有跑成。原因写在运行 Athena 的那个终端里。" }, { status: 500 });
  }
}
