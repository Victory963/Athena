/**
 * Security audit of this repository from the terminal, following the vendored
 * security-audit-skill. Same code as the chat intent; hunting waits here
 * instead of running in the background.
 *
 *   npm run audit:security                  what the latest run says
 *   npm run audit:security -- recon         reconnaissance and the coverage ledger only (no model)
 *   npm run audit:security -- hunt 4        also hunt the first 4 units with the local model seat
 *   npm run audit:security -- import <dir>  bring in a run a coding agent produced with the skill
 *
 * Nothing in the audited repository is executed, nothing is fetched, and the
 * only model asked is one on this machine.
 */
import { PrismaClient } from "@prisma/client";
import { beginAudit, importAgentRun, latestImported, latestRun, speakAuditStarted, speakAuditStatus } from "../src/lib/os/security-audit";

async function main() {
  const [mode = "status", arg] = process.argv.slice(2);
  const prisma = new PrismaClient();
  try {
    if (mode === "recon" || mode === "hunt") {
      const units = mode === "hunt" ? Math.min(40, Math.max(1, Number(arg) || 3)) : 0;
      if (units) {
        const state = await prisma.systemState.findUnique({ where: { id: 1 } }).catch(() => null);
        if (state?.killSwitch) {
          console.log("杀开关按着，不启动搜寻。");
          return;
        }
      }
      const start = await beginAudit({ hunt: units, wait: true, prisma });
      if (!start.ok) {
        console.log(start.reason);
        process.exitCode = 1;
        return;
      }
      console.log(speakAuditStarted(start));
      console.log("");
    } else if (mode === "import") {
      const imported = await importAgentRun(arg ?? null);
      if (!imported.ok) {
        console.log(`没有导入：${imported.reason}`);
        process.exitCode = 1;
        return;
      }
      console.log(`已导入 ${imported.run.name}：两份结构化文件都过了校验器。\n`);
    } else if (mode !== "status") {
      console.log("用法：npm run audit:security -- [status | recon | hunt <单元数> | import <目录>]");
      process.exitCode = 1;
      return;
    }
    console.log(speakAuditStatus(await latestRun(), null, await latestImported()));
  } finally {
    await prisma.$disconnect();
  }
}

main();
