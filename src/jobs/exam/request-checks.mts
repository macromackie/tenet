/** Asking a keeper to write itself checks for one clause. */
import { Option } from 'effect';
import type { CheckEntry, GateFeedback, ProposedCheck } from '../../protocol/index.mts';
import { readReadyKeeper } from '../ports/index.mts';
import type { ClauseWork } from './types.mts';

/** Input of `requestChecks`. `feedback` tells the keeper which cases its earlier checks or reading failed. */
type RequestChecksInput = { readonly feedback: readonly GateFeedback[]; readonly work: ClauseWork };

/**
 * The checks the keeper proposed, for the gate, and as the keeper proposed them, with the files under `assets/` each
 * needs. The gate fills in each check's `files` from everything under `assets/checks/`.
 */
export type Sharpened = { readonly checks: readonly CheckEntry[]; readonly proposed: readonly ProposedCheck[] };

/** What a keeper that proposed nothing gives. */
export const NOTHING_PROPOSED = { checks: [], proposed: [] } as const satisfies Sharpened;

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

  const proposed = await keeper.value.sharpen({ clauses: [clause.id], feedback });

  if ('kind' in proposed) {
    return NOTHING_PROPOSED;
  }

  const own = proposed.filter((check) => check.clause === clause.id);

  return { checks: own.map((check): CheckEntry => ({ files: {}, run: check.run })), proposed: own };
}
