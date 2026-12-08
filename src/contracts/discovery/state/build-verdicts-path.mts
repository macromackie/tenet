/** Building the verdict cache file path inside the state directory. */
import { join } from 'node:path';
import type { StateDirectory } from '../types.mts';

/** Input of `buildVerdictsPath`. */
type BuildVerdictsPathInput = Readonly<{ state: StateDirectory }>;

/** Returns `<state>/verdicts.jsonl`. */
export function buildVerdictsPath({ state }: BuildVerdictsPathInput): string {
  return join(state.path, 'verdicts.jsonl');
}
