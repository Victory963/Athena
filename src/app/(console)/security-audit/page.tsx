import { latestImported, latestRun, listRuns, loadRun } from "@/lib/os/security-audit";

export const dynamic = "force-dynamic";

const SEVERITY = ["critical", "high", "medium", "low", "informational"];

function severity(item: Record<string, unknown>) {
  return String(((item.severity ?? {}) as { overall_severity?: unknown }).overall_severity ?? "?");
}

/** Read-only view of the security-audit runs kept under .cache/security-audit. Runs are started from the chat or the terminal. */
export default async function SecurityAuditPage() {
  const run = await latestRun();
  const imported = await latestImported();
  const standing = imported && run && imported.dir !== run.dir ? imported : null;
  const runs = await listRuns();
  const earlier = (await Promise.all(runs.slice(-6, -1).map((dir) => loadRun(dir)))).filter((item) => item !== null).reverse();
  const athena = (run?.meta.athena ?? {}) as Record<string, unknown>;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">安全审计</h1>
      <p className="text-sm text-stone-600">
        对本仓库的只读安全审计，按仓库内固定版本的 Cloudflare security-audit-skill 进行：先侦察，再按覆盖台账找问题，每个候选发现独立验证，最后给出结构化记录。
        Athena 不执行被审计的代码，不联网，只问这台电脑上的模型；所以本机内的审计只会给出「待验证」的线索，不会给出「已确认」。
        已确认的发现来自编程代理按技能完整跑出、再导入的运行。
      </p>
      <p className="text-sm text-stone-600">
        怎么开始：在对话里说「安全审计 侦察」「安全审计 搜寻」，或在终端运行 <code>npm run audit:security</code>。这一页只读。
      </p>
      {!run ? (
        <p className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">还没有运行记录。</p>
      ) : (
        <>
          <section className="rounded border border-stone-300 bg-white px-3 py-3 text-sm">
            <h2 className="font-semibold">
              {run.name} · {run.meta.profile} · {run.meta.run_status === "complete" ? "已完成" : run.meta.run_status === "in_progress" ? "进行中或被中断" : "未完成"}
            </h2>
            <ul className="mt-2 space-y-1 text-stone-700">
              <li>来源：{run.meta.athena_import ? "编程代理按技能在沙箱里跑出后导入" : `本机内跑，只读源码、不执行；模型席位 ${String(athena.seat ?? "无")}`}</li>
              <li>源码版本：{run.meta.source_ref?.commit ? String(run.meta.source_ref.commit).slice(0, 12) : "未知"}</li>
              {run.meta.incomplete_reason ? <li>未完成的原因：{String(run.meta.incomplete_reason)}</li> : null}
              <li>
                覆盖台账 {run.units} 个单元：已覆盖 {run.counts.covered}，有候选 {run.counts.candidate}，受阻 {run.counts.blocked}，推迟 {run.counts.deferred}。推迟的单元没有被审过。
              </li>
              <li>
                记录：已确认 {run.confirmed.length}，待验证 {run.leads.length}，验证时驳回 {run.rejected.length}。没有记录的地方不代表没有问题。
              </li>
              <li>
                {run.validated === true ? "两份结构化文件都通过了技能自带的校验器。" : run.validated === false ? "结构化文件没有通过技能自带的校验器，这一轮的结论不能用。" : "运行结束时校验。"}
              </li>
            </ul>
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">已确认的发现</h2>
            {run.confirmed.length === 0 ? <p className="text-sm text-stone-600">没有。</p> : null}
            {[...run.confirmed]
              .sort((a, b) => SEVERITY.indexOf(severity(a)) - SEVERITY.indexOf(severity(b)))
              .map((item) => (
                <div key={item.fingerprint} className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">
                  <div className="text-xs text-stone-500">
                    {severity(item)} · {item.fingerprint}
                  </div>
                  <div className="font-medium">{item.title}</div>
                  <div className="text-stone-700">{String(item.description).slice(0, 400)}</div>
                </div>
              ))}
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">待验证的线索（不是已确认的漏洞，没有严重度）</h2>
            {run.leads.length === 0 ? <p className="text-sm text-stone-600">没有。</p> : null}
            {run.leads.map((item) => (
              <div key={item.fingerprint} className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">
                <div className="text-xs text-stone-500">{item.fingerprint}</div>
                <div className="font-medium">{item.title}</div>
                <div className="text-stone-700">{String(item.description).slice(0, 400)}</div>
                <div className="mt-1 text-xs text-stone-600">
                  卡在：{(Array.isArray(item.blockers) ? (item.blockers as unknown[]) : []).map(String).join("；").slice(0, 300)}
                </div>
              </div>
            ))}
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">受阻的单元（审过，但没能确认控制成立）</h2>
            {run.blocked.length === 0 ? <p className="text-sm text-stone-600">没有。</p> : null}
            {run.blocked.map((item) => (
              <div key={item.unit} className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">
                <div className="font-medium">{item.unit}</div>
                <div className="text-stone-700">{item.note.slice(0, 500)}</div>
              </div>
            ))}
          </section>
        </>
      )}
      {standing ? (
        <section className="space-y-2">
          <h2 className="font-semibold">
            更早导入的运行 {standing.name}（编程代理在沙箱里跑出，仍然有效）
          </h2>
          <p className="text-sm text-stone-600">
            本机内的运行不执行代码，不会推翻它的结论。已确认 {standing.confirmed.length}，待验证 {standing.leads.length}，驳回 {standing.rejected.length}。
          </p>
          {standing.confirmed.map((item) => (
            <div key={item.fingerprint} className="rounded border border-stone-300 bg-white px-3 py-2 text-sm">
              <div className="text-xs text-stone-500">
                {severity(item)} · {item.fingerprint}
              </div>
              <div className="font-medium">{item.title}</div>
              <div className="text-stone-700">{String(item.description).slice(0, 400)}</div>
            </div>
          ))}
        </section>
      ) : null}
      {earlier.length ? (
        <section className="space-y-1 text-sm text-stone-700">
          <h2 className="font-semibold">更早的运行</h2>
          {earlier.map((item) => (
            <div key={item.name}>
              {item.name} · {item.meta.profile} · {item.meta.run_status} · 单元 {item.units} · 已确认 {item.confirmed.length} · 待验证 {item.leads.length}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
