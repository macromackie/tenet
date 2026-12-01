import { Result } from 'effect';
import type { Case, Contract, Decision, Edit } from '../../protocol/index.mts';
import { filterScopedEdits } from './scope-edits.mts';
import type { FixContext } from './types.mts';

/** Input of `checkKeeper`. `edits` are every edit so far, kept fixes first, with paths from the project root. */
type CheckKeeperInput = {
  readonly context: FixContext;
  readonly contract: Contract;
  readonly diff: string;
  readonly edits: readonly Edit[];
  readonly summary: string;
};

type ReadHoldingInput = { readonly contract: Contract; readonly decisions: readonly Decision[] };

/** Every clause must hold. The first one that does not, or that has no decision, gives the reason. */
function readHolding({ contract, decisions }: ReadHoldingInput): Result.Result<void, string> {
  for (const { id } of contract.clauses) {
    const decision = decisions.find((found) => found.clause === id);

    if (decision === undefined) {
      return Result.fail(`the keeper of ${contract.name} gave no decision on ${id}`);
    }

    if (decision.state !== 'holds') {
      return Result.fail(`the keeper of ${contract.name} finds ${id} ${decision.state}: ${decision.why}`);
    }
  }

  return Result.void;
}

/**
 * Asks one affected contract's keeper to check every clause on the patched view of the project. Nothing is written
 * to the project. Every clause must hold. A clause the keeper leaves unverified rejects the patch with its reason.
 */
export async function checkKeeper({ context, contract, diff, edits, summary }: CheckKeeperInput): Promise<Result.Result<void, string>> {
  const keeper = context.readKeeper({ contract: contract.name });
  const scoped = filterScopedEdits({ contract, edits });
  const patchCase: Case = { edits: scoped, expected: 'holds', kind: 'fix', name: 'patch', why: summary };
  const clauses = contract.clauses.map((clause) => clause.id);
  const decisions = await keeper.check({ clauses, diff, failures: [], tree: { case: patchCase, root: context.root } });

  return readHolding({ contract, decisions });
}
