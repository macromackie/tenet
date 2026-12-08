/** Why a reading that could not finish leaves its clause unverified. */
import { Option } from 'effect';
import type { AgentFailure, Decision, FailedDecision, Reason } from '../protocol/index.mts';

/** The reason each kind of agent failure gives. A keeper that ran and submitted nothing gave a wrong answer: none. */
const CUT_REASONS = {
  budget: Option.some<Reason>('budget'),
  cancelled: Option.some<Reason>('keeper_error'),
  no_model: Option.some<Reason>('no_model'),
  no_submission: Option.none<Reason>(),
  provider: Option.some<Reason>('keeper_error'),
  replay_missing: Option.some<Reason>('keeper_error'),
} as const satisfies Readonly<Record<AgentFailure['kind'], Option.Option<Reason>>>;

/** Input of `readCutReason`. */
type ReadCutReasonInput = { readonly decision: Decision | FailedDecision };

/**
 * Why a reading was cut short, when it was: the budget ran out, the job was cancelled, no model could be reached, or a
 * model request failed for a provider reason such as a rate limit or a timeout. None for an answer the keeper gave.
 */
export function readCutReason({ decision }: ReadCutReasonInput): Option.Option<Reason> {
  if (!('failure' in decision)) {
    return Option.none();
  }

  return CUT_REASONS[decision.failure.kind];
}
