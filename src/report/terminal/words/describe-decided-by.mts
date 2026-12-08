/** Describes how a clause was decided in plain words. */
import type { DecidedBy } from '../../model/index.mts';

const DECIDED_BY_LABELS = {
  none: 'nothing yet',
  reading: 'reading',
  script: 'script',
  second_reader: 'reading, confirmed by a second reader',
} as const satisfies Readonly<Record<DecidedBy, string>>;

/** Input of `describeDecidedBy`. */
type DescribeDecidedByInput = { readonly by: DecidedBy };

/** Returns the plain-English description of `by`. */
export function describeDecidedBy({ by }: DescribeDecidedByInput): string {
  return DECIDED_BY_LABELS[by];
}
