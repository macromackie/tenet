import { Option } from 'effect';
import type { HasBudget, StopReason } from './types.mts';

/** Input of `readStop`. */
export type ReadStopInput = { readonly hasBudget: HasBudget; readonly signal: AbortSignal };

const CANCELLED = Option.some<StopReason>('cancelled');
const SPENT = Option.some<StopReason>('budget');
const GO_ON = Option.none<StopReason>();

/** Why the run must stop before the next round, none when it may go on. A cancelled run stops before a spent one. */
export function readStop({ hasBudget, signal }: ReadStopInput): Option.Option<StopReason> {
  if (signal.aborted) {
    return CANCELLED;
  }

  const hasLeft = hasBudget();

  if (!hasLeft) {
    return SPENT;
  }

  return GO_ON;
}
