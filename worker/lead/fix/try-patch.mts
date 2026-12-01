import { Result } from 'effect';
import type { Edit } from '../../protocol/index.mts';
import { acceptPatch } from './accept-patch.mts';
import { applyPatchEdits } from './apply-patch-edits.mts';
import { buildUnifiedDiff } from './build-unified-diff.mts';
import type { FixContext, Patch } from './types.mts';

/** Input of `tryPatch`. `keptEdits` are the edits of the fixes kept so far, applied before the patch. */
type TryPatchInput = { readonly context: FixContext; readonly keptEdits: readonly Edit[]; readonly patch: Patch };

/**
 * Applies the patch on top of the kept fixes in memory, then asks for acceptance. A patch whose edits no longer apply
 * on top of the kept fixes is rejected with that reason, so the lead can write it again against the patched text.
 */
export async function tryPatch({ context, keptEdits, patch }: TryPatchInput): Promise<Result.Result<readonly string[], string>> {
  const edits = [...keptEdits, ...patch.edits];
  const applied = await applyPatchEdits({ edits, root: context.root });

  if (Result.isFailure(applied)) {
    return Result.fail(`the patch does not apply on top of the fixes kept so far: ${applied.failure}`);
  }

  const diff = buildUnifiedDiff({ files: applied.success });
  const paths = patch.edits.map((edit) => edit.path);
  const touched = [...new Set(paths)];

  return await acceptPatch({ context, diff, edits, summary: patch.summary, touched });
}
