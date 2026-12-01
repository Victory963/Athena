import { prisma } from "@/lib/prisma";
import { ensureSeeded } from "@/lib/seed";
import { GRADE_LABEL, ITEM_TITLE, latestStored, type ItemId } from "@/lib/os/basics";
import { KIND_LABEL, SCOPE_LABEL, type ExposureKind, type Scope } from "@/lib/os/basics/exposure";
import type { Grade } from "@/lib/os/basics/patch";

export const dynamic = "force-dynamic";

const ORDER: ItemId[] = ["exposure", "patch", "credentials", "ratelimit", "remote-login", "backup", "retention", "canary", "coverage", "metrics"];
const TONE: Record<string, string> = {
  ok: "border-stone-300",
  attention: "border-amber-500",
  action: "border-red-600",
  unknown: "border-stone-300 border-dashed",
};

type Entry = { proto?: string; port?: number; kind?: string; scope?: string; process?: string | null; priority?: number };

/** Read-only view of the newest basics check. Checks are started from the chat or the terminal. */
export default async function BasicsPage() {
  await ensureSeeded();
  const stored = await latestStored(prisma);
  const backups = await prisma.backupRecord.findMany({ orderBy: { at: "desc" }, take: 5 });
  const byItem = new Map((stored?.items ?? []).map((item) => [item.item, item]));
  const entries = ((byItem.get("exposure")?.detail.entries as Entry[] | undefined) ?? []).filter((entry) => Number.isInteger(entry.port));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">基本功体检</h1>
      <p className="text-sm text-stone-600">
        先把基本功做扎实，再谈用 AI 找漏洞：打补丁、知道自己有哪些后门和窗户、凭据要有范围和期限、留一份攻击够不到的备份、删掉不再需要的数据、锁好远程登录、有人值守。
        这一页只读，显示最近一次体检的结果。体检只读这台电脑自己的状态，不探测别的机器，不改任何设置。
      </p>
      <p className="text-sm text-stone-600">
        怎么开始：在对话里说「体检」，或在终端运行 <code>npm run basics</code>。备份账本：<code>npm run basics -- backup</code>。
      </p>
      {!stored ? (
        <p className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">还没有体检记录。</p>
      ) : (
        <>
          <p className="text-xs text-stone-500">
            最近一次：{stored.at.toISOString()} · {stored.runId}
          </p>
          <section className="space-y-2">
            {ORDER.filter((id) => byItem.has(id)).map((id) => {
              const item = byItem.get(id)!;
              return (
                <div key={id} className={`rounded border-l-4 bg-white px-3 py-2 text-sm ${TONE[item.status] ?? TONE.unknown}`}>
                  <div className="font-medium">
                    {ITEM_TITLE[id]} · {GRADE_LABEL[item.status as Grade] ?? item.status}
                  </div>
                  <div className="text-stone-700">{item.summary}</div>
                </div>
              );
            })}
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">监听端口（按「影响 × 被够到的可能」从高到低）</h2>
            {entries.length === 0 ? (
              <p className="text-sm text-stone-600">没有读到。</p>
            ) : (
              <div className="overflow-x-auto rounded border border-stone-300 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-stone-500">
                    <tr>
                      <th className="px-3 py-1.5">优先级</th>
                      <th className="px-3 py-1.5">端口</th>
                      <th className="px-3 py-1.5">是什么</th>
                      <th className="px-3 py-1.5">谁能够到</th>
                      <th className="px-3 py-1.5">进程</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry, index) => (
                      <tr key={`${entry.proto}-${entry.port}-${entry.scope}-${index}`} className="border-t border-stone-200">
                        <td className="px-3 py-1.5">{entry.priority}</td>
                        <td className="px-3 py-1.5">
                          {entry.proto === "udp" ? "UDP " : ""}
                          {entry.port}
                        </td>
                        <td className="px-3 py-1.5">{KIND_LABEL[entry.kind as ExposureKind] ?? entry.kind}</td>
                        <td className="px-3 py-1.5">{SCOPE_LABEL[entry.scope as Scope] ?? entry.scope}</td>
                        <td className="px-3 py-1.5">{entry.process ?? "（别的账户的进程，读不到名字）"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      <section className="space-y-2">
        <h2 className="font-semibold">账本备份</h2>
        {backups.length === 0 ? <p className="text-sm text-stone-600">还没有备份过。</p> : null}
        {backups.map((row) => (
          <div key={row.id} className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">
            <div className="text-xs text-stone-500">{row.at.toISOString()}</div>
            <div>
              {row.fileName} · {row.rows} 行 · {row.sameDevice ? "和账本在同一块盘上" : "在另一块盘上"} ·{" "}
              {row.verifyOk == null ? "还没做恢复演练" : row.verifyOk ? "恢复演练通过" : "恢复演练没有通过"}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
