import { Option, Result } from 'effect';
import type { Edit } from '../../protocol/index.mts';
import { trimOutput } from '../find/index.mts';
import { checkKeeper } from './check-keeper.mts';
import type { FixContext } from './types.mts';

/**
 * Input of `acceptPatch`. `edits` are every edit so far, kept fixes first, and `touched` the paths the new patch
 * changes. Paths are relative to the project root.
 */
type AcceptPatchInput = {
  readonly context: FixContext;
  readonly diff: string;
  readonly edits: readonly Edit[];
  readonly summary: string;
  readonly touched: readonly string[];
};

type CheckSuiteInput = Pick<AcceptPatchInput, 'context' | 'edits'>;

/** Runs the fixed suite on the edits, when one is configured. */
async function checkSuite({ context, edits }: CheckSuiteInput): Promise<Result.Result<void, string>> {
  if (Option.isNone(context.runSuite)) {
    return Result.void;
  }

  const suite = await context.runSuite.value({ edits });

  if (!suite.hasPassed) {
    const tail = trimOutput({ text: suite.output });

    return Result.fail(`the fixed suite fails with the patch: ${tail}`);
  }

  return Result.void;
}

/**
 * Keeps a patch only when the keeper of every contract that governs a touched file finds all its clauses holding on
 * the patched view, and the fixed suite passes on it. Returns the names of the contracts that accepted it, or the
 * first rejection's reason.
 */
export async function acceptPatch({ context, diff, edits, summary, touched }: AcceptPatchInput): Promise<Result.Result<readonly string[], string>> {
  const affected = context.contracts.filter((contract) => contract.governed.some((path) => touched.includes(path)));

  for (const contract of affected) {
    // oxlint-disable-next-line no-await-in-loop -- Keepers are asked in contract order, and the first rejection ends the check.
    const checked = await checkKeeper({ context, contract, diff, edits, summary });

    if (Result.isFailure(checked)) {
      return Result.fail(checked.failure);
    }
  }

  const suite = await checkSuite({ context, edits });
  const names = affected.map((contract) => contract.name);

  return Result.map(suite, () => names);
}
