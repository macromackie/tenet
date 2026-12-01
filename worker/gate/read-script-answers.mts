/** The states that the listed checks give each case, one per round. */

import type { CheckEntry } from '../protocol/index.mts';
import { readScriptState } from './read-script-state.mts';
import type { CaseRuns, ScriptAnswer } from './types.mts';

/** Input of `readScriptAnswers`. */
type ReadScriptAnswersInput = { readonly caseRuns: readonly CaseRuns[]; readonly listed: readonly CheckEntry[] };

/** Gives each case the state of its listed checks only, in each round. A dropped check has no say. */
export function readScriptAnswers({ caseRuns, listed }: ReadScriptAnswersInput): readonly ScriptAnswer[] {
  return caseRuns.map(({ case: exam, rounds }) => {
    const states = rounds.map((round) => {
      const own = round.filter((paired) => listed.includes(paired.check)).map((paired) => paired.run);

      return readScriptState({ runs: own });
    });

    return { case: exam, states };
  });
}
