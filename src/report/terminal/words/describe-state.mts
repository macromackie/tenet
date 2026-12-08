/** Describes a clause `State` as the header of a card names it. */
import type { State } from '../../model/index.mts';

const STATE_LABELS = {
  holds: 'holds',
  unverified: 'unverified',
  violated: 'violated',
} as const satisfies Readonly<Record<State, string>>;

/** Input of `describeState`. */
type DescribeStateInput = { readonly state: State };

/** Returns the card-header label for a clause `State`. */
export function describeState({ state }: DescribeStateInput): string {
  return STATE_LABELS[state];
}
