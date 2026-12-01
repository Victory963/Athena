import { mkdir, rename, unlink, writeFile } from "fs/promises";
import path from "path";

/**
 * Replace a small state file in one step: write a sibling temporary file, then
 * rename it over the target. The page poll, the server's own one-minute poll
 * and the terminal command can touch the same file at the same moment; with a
 * plain write, a reader could see half a file, take it for an empty record and
 * write that back.
 */
export async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.floor(Math.random() * 1e9).toString(36)}.tmp`;
  try {
    await writeFile(temp, text, "utf8");
    await rename(temp, file);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}
