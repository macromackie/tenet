import type { RunClauseChecks, RunClauseChecksInput } from '../../../gate/index.mts';
import type { CheckRun } from '../../../protocol/index.mts';
import { CLAUSE, REFUNDS_CASES } from './refunds-project.mts';

/** Each check's result by case name, keyed by the last argument of the check's `run`. */
export type ResultRows = Readonly<Record<string, Readonly<Record<string, CheckRun['result']>>>>;

/** Input of a table runner. */
export type BuildTableRunnerInput = Readonly<{ rows: ResultRows }>;

/** Input of `runFromRows`: the input of the gate's `RunClauseChecks` port. */
type RunFromRowsInput = RunClauseChecksInput;

/** A fake runner port that answers each check on each case from the rows, finding the case by its edits. A pair left out is an error. */
export function buildTableRunner({ rows }: BuildTableRunnerInput): RunClauseChecks {
  return async function runFromRows({ checks, tree }: RunFromRowsInput): Promise<readonly CheckRun[]> {
    const handed = JSON.stringify(tree.case);
    const named = REFUNDS_CASES.find((exam) => JSON.stringify({ edits: exam.edits }) === handed);
    const caseName = named?.name ?? '';

    const runs = checks.map((check): CheckRun => {
      const result = rows[check.run.at(-1) ?? '']?.[caseName] ?? 'error';

      return { clause: CLAUSE, exit: null, findings: [], ms: 0, output: '', result, run: check.run };
    });

    return await Promise.resolve(runs);
  };
}
