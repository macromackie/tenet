/** The script exam: the listed checks alone, run three times on every case. */

import { Option } from 'effect';
import type { ExamResult } from '../protocol/index.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import type { Attempt, ScriptAnswer } from './types.mts';

/** Input of `gradeScript`. */
type GradeScriptInput = { readonly answers: readonly ScriptAnswer[] };

/** Records the three answers of every case. The script passes when every answer is the expected one. */
export function gradeScript({ answers }: GradeScriptInput): Attempt {
  const results = answers.map(
    ({ case: exam, states }): ExamResult => ({ by: 'script', case: exam.name, expected: exam.expected, got: states }),
  );

  const passed = results.every((result) => isExpectedAnswer({ result }));

  return { cut: Option.none(), hasPassed: passed, results };
}
