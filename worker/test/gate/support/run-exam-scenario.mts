/** Runs one exam with fakes in gate tests. */

import { type Examined, type ExamineInput, runGateExam } from '../../../gate/index.mts';
import type { Tree } from '../../../protocol/index.mts';
import { buildExam } from './build-exam.mts';
import { buildTable, type BuildTableInput } from './build-table.mts';

/** Input of `runExamScenario`. `overrides` replaces any field of the standard exam. */
export type RunExamScenarioInput = { readonly overrides?: Partial<ExamineInput>; readonly rows: BuildTableInput['rows'] };

/** What an exam scenario produced: the exam's outcome and every tree the fake runner received. */
export type ExamScenario = { readonly examined: Examined; readonly runnerTrees: readonly Tree[] };

/** Builds the standard exam with a fake runner answering from `rows`, applies `overrides`, and examines it. */
export async function runExamScenario({ overrides = {}, rows }: RunExamScenarioInput): Promise<ExamScenario> {
  const table = buildTable({ rows });
  const { input, runnerTrees } = buildExam({ overrides, table });
  const examined = await runGateExam(input);

  return { examined, runnerTrees };
}
