import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export function repeatCount(value: string) {
  const repeat = Number(value);
  if (!Number.isSafeInteger(repeat) || repeat < 1) throw new Error("Use --repeat with a positive integer.");
  return repeat;
}

export async function inParallel<T, U>(
  list: T[],
  work: (item: T) => Promise<U>,
  values: { "at-once": string; save?: string | undefined },
) {
  const limit = Number(values["at-once"]);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 48) throw new Error("Use --at-once with 1 to 48.");
  if (!list.length) throw new Error("No matching cases.");
  const path = values.save;
  if (path) mkdirSync(dirname(path), { recursive: true });
  let next = 0;
  const results: U[] = [];
  let failure: { error: unknown } | undefined;
  async function worker() {
    while (!failure && next < list.length) {
      const index = next++;
      try {
        results[index] = await work(list[index]!);
        if (path) {
          const completed = results.filter((value) => value !== undefined);
          const temp = `${path}.${process.pid}.tmp`;
          writeFileSync(temp, JSON.stringify(completed, null, 1));
          renameSync(temp, path);
        }
      } catch (error) {
        // Stop starting paid work. Let the other workers finish their current trials.
        failure ??= { error };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  if (failure) throw failure.error;
  return results;
}
