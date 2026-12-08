/** Describes why a clause is unverified in plain words. */
import type { Reason } from '../../model/index.mts';

const REASON_LABELS = {
  behavior_changed: 'the behavior changed, and a question asks whether that was intended',
  budget: 'the budget was spent, or what was left could not cover this clause',
  check_error: 'a check ended with an error or hit a limit, or its keeper found it at fault',
  disagreement: 'the keeper saw a violation that the second reader did not confirm',
  exam_failed: 'the keeper failed its exam on this clause',
  keeper_error: 'the keeper could not finish',
  no_model: 'the clause needs reading, and no model key is set',
  not_examined: 'the clause has no exam yet',
  receipt_stale: 'the clause, a check or a case changed after the exam',
} as const satisfies Readonly<Record<Reason, string>>;

/** Input of `describeReason`. */
type DescribeReasonInput = { readonly reason: Reason };

/** Returns the plain-English explanation for an unverified `Reason`. */
export function describeReason({ reason }: DescribeReasonInput): string {
  return REASON_LABELS[reason];
}
