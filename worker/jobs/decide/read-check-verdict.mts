/** The verdict that a clause's listed checks give it alone. */
import { Option } from 'effect';
import type { CheckRun, Clause, FailedCheck } from '../../protocol/index.mts';
import { buildQuestion } from './build-question.mts';
import { buildVerdict } from './build-verdict.mts';
import type { Verdict } from './types.mts';

/** How many characters of a check's output a question keeps as its detail, from the end. */
const DETAIL_LENGTH = 2_000;

/** Input of `readCheckVerdict`. `runs` are the clause's own runs, in order: the runner stops at the first that fails. */
type ReadCheckVerdictInput = { readonly clause: Clause; readonly runs: readonly CheckRun[] };

/** Input of `convertFailedCheck`. */
type ConvertFailedCheckInput = { readonly run: CheckRun };

/** The failed check as a `clause` event reports it. */
function convertFailedCheck({ run }: ConvertFailedCheckInput): FailedCheck {
  return { exit: run.exit, ms: run.ms, output: run.output, run: run.run };
}

/** Input of `readChanged`. */
type ReadChangedInput = { readonly check: FailedCheck; readonly clause: Clause; readonly run: CheckRun };

/** An observed clause whose check fails may record a fix, so it raises a question and is never `violated`. */
function readChanged({ check, clause, run }: ReadChangedInput): Verdict {
  const text = `The check ${run.run.join(' ')} now fails, so "${clause.sentence}" may no longer describe the code.`;
  const first = run.findings.at(0);
  const finding = Option.fromUndefinedOr(first);
  const detail = run.output.slice(-DETAIL_LENGTH);
  const question = buildQuestion({ clause: clause.id, detail, finding, kind: 'behavior_change', text });

  return buildVerdict({ by: 'script', check, clause, findings: run.findings, question, reason: 'behavior_changed', state: 'unverified' });
}

/**
 * All checks pass: `holds`. A check that ended other than with exit 0 or 1: `unverified` with `check_error`. A
 * failing check: `violated`, with no second opinion, except on an observed clause, which raises a question.
 */
export function readCheckVerdict({ clause, runs }: ReadCheckVerdictInput): Verdict {
  const last = runs.at(-1);

  if (last === undefined || last.result === 'holds') {
    return buildVerdict({ by: 'script', clause, state: 'holds' });
  }

  const check = convertFailedCheck({ run: last });

  if (last.result === 'error') {
    return buildVerdict({ by: 'script', check, clause, reason: 'check_error', state: 'unverified' });
  }

  if (clause.source.type === 'observed') {
    return readChanged({ check, clause, run: last });
  }

  return buildVerdict({ by: 'script', check, clause, findings: last.findings, state: 'violated' });
}
