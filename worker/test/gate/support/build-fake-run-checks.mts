/** A fake runner for gate tests that answers from a table. */

import type { RunClauseChecks, RunClauseChecksInput } from '../../../gate/index.mts';
import type { CheckEntry, CheckRun, Tree } from '../../../protocol/index.mts';
import { CLAUSE } from './constants.mts';
import { readCaseName } from './read-case-name.mts';

/** The result of each check, by check name, then by case name. A pair the table leaves out is an error. */
export type ResultTable = ReadonlyMap<string, ReadonlyMap<string, CheckRun['result']>>;

/** Input of `buildFakeRunChecks`. */
export type BuildFakeRunChecksInput = { readonly table: ResultTable };

/** The fake runner and every tree it has received so far. */
export type FakeRunChecks = { readonly runChecks: RunClauseChecks; readonly trees: readonly Tree[] };

type BuildRunInput = { readonly caseName: string; readonly check: CheckEntry; readonly table: ResultTable };

function buildRun({ caseName, check, table }: BuildRunInput): CheckRun {
  const name = check.run.at(-1) ?? '';
  const result = table.get(name)?.get(caseName) ?? 'error';

  return { clause: CLAUSE, exit: 0, findings: [], ms: 1, output: `${name} on ${caseName}`, result, run: check.run };
}

/** Input of `runChecks`: the input of the gate's `RunClauseChecks` port. */
type RunChecksInput = RunClauseChecksInput;

/** Builds a `RunClauseChecks` that looks up each check's result on the tree's case, and records each tree. */
export function buildFakeRunChecks({ table }: BuildFakeRunChecksInput): FakeRunChecks {
  const trees: Tree[] = [];

  async function runChecks({ checks, tree }: RunChecksInput): Promise<readonly CheckRun[]> {
    trees.push(tree);

    const caseName = readCaseName({ tree });
    const runs = checks.map((check) => buildRun({ caseName, check, table }));

    return await Promise.resolve(runs);
  }

  return { runChecks, trees };
}
