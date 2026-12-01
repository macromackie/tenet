/** Runs one exam scenario per random table, for property tests. */

import type { ExamineInput } from '../../../../gate/index.mts';
import type { BuildTableInput } from '../build-table.mts';
import { RANDOM_TRIALS } from '../constants.mts';
import { type ExamScenario, runExamScenario } from '../run-exam-scenario.mts';
import { buildRandomRows } from './build-random-rows.mts';

/** Input of `runRandomScenarios`. `extraRows` are added to every random table. */
export type RunRandomScenariosInput = { readonly extraRows?: BuildTableInput['rows']; readonly overrides?: Partial<ExamineInput> };

/** One random trial: its seed, its rows and what the exam produced. */
export type RandomTrial = ExamScenario & { readonly rows: BuildTableInput['rows']; readonly seed: number };

/** Runs the standard exam on `RANDOM_TRIALS` random tables, seeded 1, 2, 3 and so on. */
export async function runRandomScenarios({ extraRows = [], overrides = {} }: RunRandomScenariosInput): Promise<readonly RandomTrial[]> {
  const trials: RandomTrial[] = [];

  for (let seed = 1; seed <= RANDOM_TRIALS; seed += 1) {
    const rows = [...buildRandomRows({ seed }), ...extraRows];
    // oxlint-disable-next-line no-await-in-loop -- Trials run in turn so each one's fakes record only its own calls.
    const scenario = await runExamScenario({ overrides, rows });

    trials.push({ ...scenario, rows, seed });
  }

  return trials;
}
