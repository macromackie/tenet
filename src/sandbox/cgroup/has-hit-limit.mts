import { Effect } from 'effect';
import type { Cgroup, Counter } from './cgroup-types.mts';
import { readText } from './read-text.mts';

/** Input of `hasHitLimit`. */
type HasHitLimitInput = Readonly<{ cgroup: Cgroup }>;

type ReadCountInput = Readonly<{ counter: Counter }>;

/** The counters are read one after another. */
const READ_CONCURRENCY = 1;

/** The value of one event count. One that cannot be read is not a number, which counts as no event. */
async function readCount({ counter: { file, key } }: ReadCountInput): Promise<number> {
  const text = await readText({ path: file });
  const prefix = `${key} `;
  const line = text.split('\n').find((one) => one.startsWith(prefix)) ?? prefix;
  const value = line.slice(prefix.length);

  return Number(value);
}

/** Whether the kernel enforced a limit of the group during the run: a memory kill or a refused process. */
export async function hasHitLimit({ cgroup }: HasHitLimitInput): Promise<boolean> {
  const reading = Effect.forEach(cgroup.counters, (counter) => Effect.promise(async () => await readCount({ counter })), {
    concurrency: READ_CONCURRENCY,
  });

  const counts = await Effect.runPromise(reading);

  return counts.some((count) => count > 0);
}
