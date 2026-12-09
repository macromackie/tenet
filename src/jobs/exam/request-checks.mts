/** Asking a keeper to write itself checks for one clause. */
import { Option } from 'effect';
import type { CheckEntry, GateFeedback, Keeper, ProposedCheck } from '../../protocol/index.mts';
import { readReadyKeeper } from '../ports/index.mts';
import { runTraced } from '../trace/index.mts';
import type { ClauseWork } from './types.mts';

/** Input of `requestChecks`. `feedback` tells the keeper which cases its earlier checks or reading failed. */
type RequestChecksInput = { readonly feedback: readonly GateFeedback[]; readonly work: ClauseWork };

type SharpenKeeperInput = Readonly<{
  clauseId: string;
  contractName: string;
  feedback: readonly GateFeedback[];
  keeper: Keeper;
}>;

/**
 * The checks the keeper proposed, for the gate, and as the keeper proposed them, with the files under `assets/` each
 * needs. The gate scopes each check's `files` to the files it uses, referenced sibling helpers, and `checks/lib/`.
 */
export type Sharpened = { readonly checks: readonly CheckEntry[]; readonly proposed: readonly ProposedCheck[] };

/** What a keeper that proposed nothing gives. */
export const NOTHING_PROPOSED = { checks: [], proposed: [] } as const satisfies Sharpened;

async function requestKeeperChecks({ clauseId, contractName, feedback, keeper }: SharpenKeeperInput): ReturnType<Keeper['sharpen']> {
  async function runSharpen(): ReturnType<Keeper['sharpen']> {
    return await keeper.sharpen({ clauses: [clauseId], feedback });
  }

  return await runTraced({
    attributes: { clause: clauseId, contract: contractName, feedback: feedback.length },
    name: 'sharpen',
    run: runSharpen,
  });
}

/**
 * Has the keeper sharpen: it writes check files through its own tool, which emits a `wrote` event for each, and
 * returns the checks it proposes. Without a model, once the budget is spent, or when the keeper fails, nothing is
 * proposed.
 */
export async function requestChecks({ feedback, work }: RequestChecksInput): Promise<Sharpened> {
  const { clause, contract, ports } = work;
  const keeper = readReadyKeeper({ name: contract.name, ports });

  if (Option.isNone(keeper)) {
    return NOTHING_PROPOSED;
  }

  const proposed = await requestKeeperChecks({ clauseId: clause.id, contractName: contract.name, feedback, keeper: keeper.value });

  if ('kind' in proposed) {
    return NOTHING_PROPOSED;
  }

  const own = proposed.filter((check) => check.clause === clause.id);

  return {
    checks: own.map((check): CheckEntry => {
      const pairs = check.files.map((file) => [file, ''] as const);
      // ast-grep-ignore: object-from-entries-typescript -- Preserves declared check file keys for scoped hashing in runScriptExam.
      const files = Object.fromEntries(pairs);

      return { files, run: check.run };
    }),
    proposed: own,
  };
}
