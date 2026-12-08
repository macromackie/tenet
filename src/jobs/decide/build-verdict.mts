/** Building one verdict with the fields it leaves out filled in. */
import { Option } from 'effect';
import type { Clause, FailedCheck, Finding, Question, Reason, State } from '../../protocol/index.mts';
import type { DecidedBy, Verdict } from './types.mts';

/** Input of `buildVerdict`. Every field left out is empty: no check, no cost, no findings, no question, no reason. */
type BuildVerdictInput = {
  readonly by: DecidedBy;
  readonly check?: FailedCheck;
  readonly clause: Clause;
  readonly costUsd?: number;
  readonly findings?: readonly Finding[];
  readonly question?: Question;
  readonly reason?: Reason;
  readonly state: State;
};

/** Builds a verdict. */
export function buildVerdict({ by, check, clause, costUsd = 0, findings = [], question, reason, state }: BuildVerdictInput): Verdict {
  return {
    by,
    check: Option.fromUndefinedOr(check),
    clause,
    costUsd,
    findings,
    question: Option.fromUndefinedOr(question),
    reason: Option.fromUndefinedOr(reason),
    state,
  };
}
