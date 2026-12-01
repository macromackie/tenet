/** Runs the checks of a contract's receipt in the real sandbox, as a keeper's checks run. */

import type { Contract, Isolated } from '../../../protocol/index.mts';
import { runIsolated } from '../../sandbox/index.mts';

/** Input of `runChecks`. */
export type RunChecksInput = { readonly contract: Contract; readonly root: string };

/** Runs every check of every clause, one at a time, in a sandboxed view of the project with its root as the working folder. */
export async function runChecks({ contract, root }: RunChecksInput): Promise<readonly Isolated[]> {
  const entries = Object.values(contract.receipt?.clauses ?? {});
  const checks = entries.flatMap((entry) => entry.checks);
  const runs: Isolated[] = [];

  for (const check of checks) {
    // oxlint-disable-next-line no-await-in-loop -- Checks run in order, as a keeper runs them.
    const run = await runIsolated({ argv: check.run, cwd: '', root });

    runs.push(run);
  }

  return runs;
}
