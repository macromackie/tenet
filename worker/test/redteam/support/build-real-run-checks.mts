import type { RunClauseChecks, RunClauseChecksInput } from '../../../gate/index.mts';
import type { CheckRun, Contract } from '../../../protocol/index.mts';
import { runChecks } from '../../sandbox/index.mts';

/** Input of `buildRealRunChecks`: the contract and the clause whose candidate checks the gate runs. */
export type BuildRealRunChecksInput = Readonly<{ clause: string; contract: Contract }>;

/** Input of `runCandidates`: the input of the gate's `RunClauseChecks` port. */
type RunCandidatesInput = RunClauseChecksInput;

/**
 * The gate's runner port wired to the real runner and sandbox: the candidate checks are listed in a receipt for the
 * clause, and the runner runs them on the tree the gate asks for.
 */
export function buildRealRunChecks({ clause, contract }: BuildRealRunChecksInput): RunClauseChecks {
  return async function runCandidates({ checks, tree }: RunCandidatesInput): Promise<readonly CheckRun[]> {
    const entry = { checks, sentence: 'blake3:sentence', settled_by: 'none' } as const;
    const receipt = { clauses: { [clause]: entry }, contract: contract.name, schema: 'tenet.receipt/1' } as const;

    return await runChecks({ clauses: [clause], contract: { ...contract, receipt }, tree });
  };
}
