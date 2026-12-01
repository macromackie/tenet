/** The gate's check runner for one clause, built on the runner. */
import type { Limiter } from '../../agent/index.mts';
import type { RunClauseChecks, RunClauseChecksInput } from '../../gate/index.mts';
import type { CheckEntry, CheckRun, Contract, RunChecks } from '../../protocol/index.mts';

/** Input of `buildRunClauseChecks`. `lane` is shared by every gate of the contract and runs one call at a time. */
type BuildRunClauseChecksInput = {
  readonly clause: string;
  readonly contract: Contract;
  readonly lane: Limiter;
  readonly runChecks: RunChecks;
};

/** Input of `listOnly`. */
type ListOnlyInput = { readonly check: CheckEntry; readonly clause: string; readonly contract: Contract };

/** The output of a check the runner returned no run for. */
const NO_RUN = 'the runner returned no run for this check';

/** The contract as it would be with this one check listed for the clause and nothing else. */
function listOnly({ check, clause, contract }: ListOnlyInput): Contract {
  const entry = { checks: [check], sentence: '', settled_by: 'script' } as const;
  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps its clauses as a plain object.
  const clauses = Object.fromEntries([[clause, entry]]);

  return { ...contract, receipt: { clauses, contract: contract.name, schema: 'tenet.receipt/1' } };
}

/** Input of `runInTurn`: the input of the gate's `RunClauseChecks` port. */
type RunInTurnInput = RunClauseChecksInput;

/**
 * Builds a `RunClauseChecks` for one clause. Each check runs on its own, so every check gets one run even after an
 * earlier one failed, and the runs come back in the order of the checks. A call waits for the contract's lane, so the
 * checks of one contract run one after another however many gates ask at once.
 */
export function buildRunClauseChecks({ clause, contract, lane, runChecks }: BuildRunClauseChecksInput): RunClauseChecks {
  async function runInTurn({ checks, tree }: RunInTurnInput): Promise<readonly CheckRun[]> {
    const runs: CheckRun[] = [];

    for (const check of checks) {
      const listed = listOnly({ check, clause, contract });
      // oxlint-disable-next-line no-await-in-loop -- Checks of one contract run one after another, so one contract never holds more than one sandbox at a time.
      const [run] = await runChecks({ clauses: [clause], contract: listed, tree });
      const missing: CheckRun = { clause, exit: null, findings: [], ms: 0, output: NO_RUN, result: 'error', run: check.run };

      runs.push(run ?? missing);
    }

    return runs;
  }

  return async function runClauseChecks(input: RunClauseChecksInput): Promise<readonly CheckRun[]> {
    async function runTask(): Promise<readonly CheckRun[]> {
      return await runInTurn(input);
    }

    return await lane.run({ runTask });
  };
}
