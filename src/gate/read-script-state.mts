/** The state that a clause's listed checks give it on one tree. */

import type { CheckRun, State } from '../protocol/index.mts';

/** Input of `readScriptState`. */
type ReadScriptStateInput = { readonly runs: readonly CheckRun[] };

/**
 * A clause is `violated` when any listed check fails, `unverified` when none fails but one errors, and `holds` when
 * all pass. With no runs the clause holds vacuously, which never matches a bug case.
 */
export function readScriptState({ runs }: ReadScriptStateInput): State {
  if (runs.some((run) => run.result === 'violated')) {
    return 'violated';
  }

  if (runs.some((run) => run.result === 'error')) {
    return 'unverified';
  }

  return 'holds';
}
