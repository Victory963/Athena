/**
 * A sentence for the owner when the server's memory is running out.
 *
 * `npm run dev` runs Next's development server, which keeps debugging records for every request and
 * gives none of them back. Measured on 2026-12-07: a reading of the watch left about 0.4 MB behind,
 * a page about 1 MB, and a server that did nothing but keep its own watch ran out of memory after
 * five and a half days. The production server (`npm run serve`) stayed flat under the same requests.
 *
 * A watch that stops without a word is the worst way for it to stop. So well before the memory runs
 * out the owner is told, in the chat, what is happening and what to do.
 */

/** The share of the heap limit at which the owner is told. At the measured rate this leaves days, not minutes. */
export const MEMORY_NOTE_AT = 0.6;

export function memoryNote(input: { heapUsed: number; limit: number; dev: boolean }): string | null {
  if (!(input.limit > 0) || !(input.heapUsed >= 0)) return null;
  const share = input.heapUsed / input.limit;
  if (share < MEMORY_NOTE_AT) return null;
  const percent = Math.min(99, Math.round(share * 100));
  return input.dev
    ? `Athena 现在是用开发模式（npm run dev）跑的。这种模式会给每个请求留着调试记录，内存只涨不落，现在已经用到上限的 ${percent}%。照这样下去它会自己停掉，值守也就跟着停了。请在运行它的终端里按 Ctrl + C 停下，改用 npm run serve 启动。`
    : `Athena 的内存已经用到上限的 ${percent}%。正常使用时不会这样：请重启 Athena。重启之后还一直涨的话，这是个该报告的问题。`;
}
