import { Result } from 'effect';
import { applyPatchEdits } from './apply-patch-edits.mts';
import { buildUnifiedDiff } from './build-unified-diff.mts';
import { MAX_PATCH_ATTEMPTS } from './constants.mts';
import { tryPatch } from './try-patch.mts';
import type { FixContext, FixOutcome, FixTarget, KeptFix } from './types.mts';
import { writePatch } from './write-patch.mts';

/** Input of `fixBug`. `kept` are the fixes kept earlier in the run, which this one is written on top of. */
type FixBugInput = { readonly context: FixContext; readonly kept: readonly KeptFix[]; readonly target: FixTarget };

type RunAttemptInput = FixBugInput & { readonly feedback: readonly string[]; readonly keptDiff: string };
type ReadKeptDiffInput = Omit<FixBugInput, 'target'>;
type Attempt = { readonly costUsd: number; readonly outcome: Result.Result<FixOutcome, string> };

/** One attempt: write a patch, then try it. A finished outcome is a success, and a rejection's reason is a failure to retry on. */
async function runAttempt({ context, feedback, kept, keptDiff, target }: RunAttemptInput): Promise<Attempt> {
  const written = await writePatch({ context, feedback, kept: keptDiff, target });
  const { costUsd } = written;

  if (Result.isFailure(written.patch)) {
    return { costUsd, outcome: Result.succeed({ costUsd, kind: 'dropped', reason: `the patch job failed: ${written.patch.failure}` }) };
  }

  const patch = written.patch.success;

  if (patch.edits.length === 0) {
    return { costUsd, outcome: Result.succeed({ costUsd, kind: 'dropped', reason: `no fix: ${patch.summary}` }) };
  }

  const keptEdits = kept.flatMap((fix) => fix.edits);
  const accepted = await tryPatch({ context, keptEdits, patch });

  return { costUsd, outcome: Result.map(accepted, (acceptedBy) => ({ costUsd, fix: { ...patch, acceptedBy, covered: [], target }, kind: 'kept' })) };
}

/** The diff of the fixes kept so far, shown to the lead so it writes on top of them. */
async function readKeptDiff({ context, kept }: ReadKeptDiffInput): Promise<string> {
  const edits = kept.flatMap((fix) => fix.edits);
  const applied = await applyPatchEdits({ edits, root: context.root });

  if (Result.isFailure(applied)) {
    return '';
  }

  return buildUnifiedDiff({ files: applied.success });
}

/**
 * Fixes one bug: the lead writes a patch, and on rejection writes again with the rejecting keeper's reason or the
 * suite's output tail, up to `MAX_PATCH_ATTEMPTS` patches. An empty patch or a failed job drops the bug at once.
 */
// ast-grep-ignore: function-verbs-typescript -- The lead's brief names the fix loop's steps `fixBug` and `fixTargets`.
export async function fixBug(input: FixBugInput): Promise<FixOutcome> {
  const keptDiff = await readKeptDiff(input);
  const feedback: string[] = [];
  let costUsd = 0;

  while (feedback.length < MAX_PATCH_ATTEMPTS) {
    // oxlint-disable-next-line no-await-in-loop -- Attempts run in turn, because each one learns from the rejection before it.
    const attempt = await runAttempt({ ...input, feedback, keptDiff });

    costUsd += attempt.costUsd;

    if (Result.isSuccess(attempt.outcome)) {
      return { ...attempt.outcome.success, costUsd };
    }

    feedback.push(attempt.outcome.failure);
  }

  return { costUsd, kind: 'dropped', reason: `every patch was rejected; the last one because ${feedback.at(-1) ?? 'of nothing'}` };
}
