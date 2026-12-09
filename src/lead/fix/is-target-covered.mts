/** Checks whether a target clause already holds on previously kept fixes without writing a new patch. */

import { Result } from 'effect';
import { applyPatchEdits } from './apply-patch-edits.mts';
import { buildUnifiedDiff } from './build-unified-diff.mts';
import type { FixContext, FixTarget, KeptFix } from './types.mts';
import { verifyContractClauses } from './verify-contract.mts';

type IsTargetCoveredInput = {
  readonly context: FixContext;
  readonly kept: readonly KeptFix[];
  readonly target: FixTarget;
};

/** Returns true when `target` already holds on the edits of previously kept fixes. */
export async function isTargetCovered({ context, kept, target }: IsTargetCoveredInput): Promise<boolean> {
  const edits = kept.flatMap((fix) => fix.edits);
  const applied = await applyPatchEdits({ edits, root: context.root });

  if (Result.isFailure(applied)) {
    return false;
  }

  const diff = buildUnifiedDiff({ files: applied.success });

  const checked = await verifyContractClauses({
    clauses: [target.clause.id],
    context,
    contract: target.contract,
    diff,
    edits,
    summary: 'verify whether kept fixes already satisfy target',
  });

  return Result.isSuccess(checked);
}
