import { performance } from 'node:perf_hooks';
import type { Isolated } from '../protocol/index.mts';

/** Input of a spawn failure: the reason and when the run started, from `performance.now()`. */
type FailSpawnInput = Readonly<{ message: string; started: number }>;

/** Report a run that ended before its command started. */
export function failSpawn({ message, started }: FailSpawnInput): Isolated {
  const now = performance.now();
  const ms = Math.round(now - started);

  return { ended: 'spawn', exit: null, ms, output: message, truncated: false };
}
