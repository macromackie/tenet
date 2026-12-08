/** Looking up a cached verdict line for a contract clause and key. */
import { Option } from 'effect';
import type { VerdictLine, Verdicts } from './types.mts';

/** Input of `findVerdict`. */
type FindVerdictInput = Readonly<{ clause: string; contract: string; key: string; verdicts: Verdicts }>;

/** Looks up the cached verdict for `(contract, clause)` under `key`. */
export function findVerdict({ clause, contract, key, verdicts }: FindVerdictInput): Option.Option<VerdictLine> {
  const found = verdicts.lines.get(key);

  if (found?.contract === contract && found.clause === clause) {
    return Option.some(found);
  }

  return Option.none();
}
