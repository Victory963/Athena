import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ensureSeeded } from "@/lib/seed";
import { PLAYBOOKS, STATION_LABEL, STATUS_LABEL, listSessions, loadSession, runPlaybook, type Glance, type PlaybookName, type Station } from "@/lib/os/playbook";
import { VERDICT_LABEL, type Verdict } from "@/lib/os/playbook/posture";
import { REPORT_MAX_CHARS } from "@/lib/os/playbook/threat-intel";

export const dynamic = "force-dynamic";

const TONE: Record<string, string> = { completed: "border-stone-300", ended_with_failures: "border-amber-500", in_progress: "border-stone-300 border-dashed" };

/** The form's button: run a playbook on the pasted report, then show the session. */
async function start(form: FormData) {
  "use server";
  await ensureSeeded();
  const name = String(form.get("playbook") ?? "protect-against-a-threat");
  const playbook = PLAYBOOKS.find((item) => item.name === name);
  const text = String(form.get("text") ?? "").slice(0, REPORT_MAX_CHARS + 1);
  if (!playbook || (playbook.needsReport && text.trim().length < 80)) redirect("/playbooks?error=short");
  const port = Number(process.env.ATHENA_LISTEN_PORT);
  const result = await runPlaybook({ prisma, name: playbook.name as PlaybookName, text, title: String(form.get("title") ?? "").slice(0, 160) || undefined, athenaPort: Number.isInteger(port) ? port : null }).catch(() => null);
  redirect(result?.id ? `/playbooks?id=${result.id}` : "/playbooks?error=failed");
}

/** Playbooks: one threat report in, four answers out. The page starts a run and shows the runs so far. */
export default async function PlaybooksPage({ searchParams }: { searchParams: Promise<{ id?: string; error?: string }> }) {
  await ensureSeeded();
  const { id, error } = await searchParams;
  const session = id ? await loadSession(prisma, id) : null;
  const sessions = await listSessions(prisma, 15);
  const glance: Glance = session ? JSON.parse(session.glance) : {};
  const stations = (PLAYBOOKS.find((item) => item.name === session?.playbook)?.stations ?? []) as Station[];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">防护剧本</h1>
      <p className="text-sm text-stone-600">
        给一份威胁报告，得到四个回答：对方做了什么、我暴露吗、我看得见吗、先修什么。每一站都只读：读你贴的文章，读这台电脑自己的配置和日志。不连接别的机器，不改任何设置，起草的检测一条也不会被自动启用。
      </p>
      {error ? <p className="rounded border border-amber-500 bg-white px-3 py-2 text-sm">{error === "short" ? "这个剧本要一份威胁报告的正文：把文章的文字贴进来，至少几句话。" : "这一次没有跑成。"}</p> : null}

      {session ? (
        <section className="space-y-3">
          <div className={`rounded border-l-4 bg-white px-3 py-2 text-sm ${TONE[session.status] ?? TONE.in_progress}`}>
            <div className="font-medium">
              {PLAYBOOKS.find((item) => item.name === session.playbook)?.title ?? session.playbook}：{session.title}
            </div>
            <div className="text-stone-700">
              {STATUS_LABEL[session.status] ?? session.status}
              {session.verdict ? ` · 结论：${VERDICT_LABEL[session.verdict as Verdict] ?? session.verdict}` : ""} · {session.startedAt.toISOString().slice(0, 16).replace("T", " ")} · 会话 {session.id}
            </div>
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            {stations.map((station) => (
              <div key={station} className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">
                <div className="font-medium">{STATION_LABEL[station]}</div>
                <ul className="mt-1 list-disc pl-4 text-stone-700">
                  {(glance[station] ?? ["没有结果"]).map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {session.steps.map((step) => (
            <details key={step.id} className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium">
                {STATION_LABEL[step.station as Station] ?? step.station}
                {step.status === "failed" ? "（没有做完）" : ""}
              </summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs leading-5 text-stone-800">{step.report}</pre>
            </details>
          ))}
          <p className="text-xs text-stone-500">这些报告是按词、句式和配置读出来的，可能漏，也可能读多。用之前自己看一遍。</p>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-semibold">开始一次</h2>
        <form action={start} className="space-y-2 rounded border border-stone-300 bg-white px-3 py-3 text-sm">
          <label className="block">
            <span className="text-stone-700">剧本</span>
            <select name="playbook" className="mt-1 block w-full rounded border border-stone-300 px-2 py-1" defaultValue="protect-against-a-threat">
              {PLAYBOOKS.map((playbook) => (
                <option key={playbook.name} value={playbook.name}>
                  {playbook.title}
                  {playbook.needsReport ? "" : "（不用报告）"}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-stone-700">报告的名字（可以不填）</span>
            <input name="title" maxLength={160} className="mt-1 block w-full rounded border border-stone-300 px-2 py-1" />
          </label>
          <label className="block">
            <span className="text-stone-700">报告的正文：把文章的文字贴在这里。Athena 不去取网址。</span>
            <textarea name="text" rows={8} maxLength={REPORT_MAX_CHARS} className="mt-1 block w-full rounded border border-stone-300 px-2 py-1 font-mono text-xs" />
          </label>
          <button type="submit" className="rounded bg-stone-800 px-3 py-1.5 text-white">
            开始
          </button>
        </form>
        <ul className="list-disc space-y-1 pl-5 text-sm text-stone-600">
          {PLAYBOOKS.map((playbook) => (
            <li key={playbook.name}>
              {playbook.title}：{playbook.does}
            </li>
          ))}
        </ul>
        <p className="text-sm text-stone-600">
          终端里：<code>npm run playbook -- protect 报告.txt</code>。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">做过的会话</h2>
        {sessions.length === 0 ? (
          <p className="text-sm text-stone-600">还没有。</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {sessions.map((row) => (
              <li key={row.id}>
                <Link href={`/playbooks?id=${row.id}`} className="underline">
                  {row.startedAt.toISOString().slice(0, 16).replace("T", " ")}
                </Link>{" "}
                {STATUS_LABEL[row.status] ?? row.status}
                {row.verdict ? ` · ${VERDICT_LABEL[row.verdict as Verdict] ?? row.verdict}` : ""} · {PLAYBOOKS.find((item) => item.name === row.playbook)?.title ?? row.playbook}：{row.title}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
