/** The false alarm rule: a check is listed only if it holds on every case that must hold, every time. */

import { Option } from 'effect';
import type { CheckEntry, CheckRun, GateFeedback, State } from '../protocol/index.mts';
import type { CaseRuns, Selected } from './types.mts';

/** Input of `selectListed`. */
type SelectListedInput = {
  readonly caseRuns: readonly CaseRuns[];
  readonly checks: readonly CheckEntry[];
  readonly clause: string;
};

type ReadFeedbackStateInput = { readonly result: CheckRun['result'] };

/** A check that errored gives no verdict, so it reports `unverified`. */
function readFeedbackState({ result }: ReadFeedbackStateInput): State {
  if (result === 'error') {
    return 'unverified';
  }

  return result;
}

type ReadFalseAlarmInput = SelectListedInput & { readonly check: CheckEntry };

/** The feedback for the first case that must hold on which the check does not give `holds` every time, if any. */
function readFalseAlarm({ caseRuns, check, clause }: ReadFalseAlarmInput): Option.Option<GateFeedback> {
  for (const { case: exam, rounds } of caseRuns) {
    const results = rounds.flatMap((round) => round.filter((paired) => paired.check === check).map((paired) => paired.run.result));

    if (exam.expected === 'holds' && results.some((result) => result !== 'holds')) {
      const got = results.map((result) => readFeedbackState({ result }));

      return Option.some({ case: exam.name, clause, got, kind: exam.kind });
    }
  }

  return Option.none();
}

/**
 * Keeps each check that gives `holds` on every case that must hold, every time it runs. Every other check is a false
 * alarm: it is dropped, and the keeper is told the first case it failed, by name and kind, with the answers it gave.
 */
export function selectListed(input: SelectListedInput): Selected {
  const alarms = input.checks.map((check) => ({ alarm: readFalseAlarm({ ...input, check }), check }));
  const listed = alarms.filter(({ alarm }) => Option.isNone(alarm)).map(({ check }) => check);
  const dropped = alarms.filter(({ alarm }) => Option.isSome(alarm)).map(({ check }) => check);
  const feedback = alarms.flatMap(({ alarm }) => Option.toArray(alarm));

  return { dropped, feedback, listed };
}
