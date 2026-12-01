import { Option } from 'effect';
import type { Round, StepFailure, Tally } from './types.mts';

/** Input of `endRound`. */
type EndRoundInput = { readonly failure: StepFailure; readonly path: string; readonly tally: Tally };

/** A round that a failed step ended early, with what it counted before the step failed. */
export function endRound({ failure, path, tally }: EndRoundInput): Round {
  const ended = Option.some(failure);

  return { failure: ended, path, tally };
}
