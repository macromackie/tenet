/** Whether one exam result gave the expected answer every time. */

import type { ExamResult } from '../protocol/index.mts';

/** Input of `isExpectedAnswer`. */
type IsExpectedAnswerInput = { readonly result: ExamResult };

/** True when the result has at least one answer and every answer is the expected one. `unverified` never is. */
export function isExpectedAnswer({ result }: IsExpectedAnswerInput): boolean {
  return result.got.length > 0 && result.got.every((state) => state === result.expected);
}
