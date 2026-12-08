/** Reads the exam of an examined clause in gate tests. */

import { strict as assert } from 'node:assert';
import type { Examined } from 'tenet/gate';
import type { Exam } from 'tenet/protocol';

/** Input of `readExam`. */
type ReadExamInput = { readonly examined: Examined };

/** The entry's exam. Fails the test when the entry has none. */
export function readExam({ examined }: ReadExamInput): Exam {
  const { exam } = examined.entry;

  assert.ok(exam, 'the receipt entry has no exam');

  return exam;
}
