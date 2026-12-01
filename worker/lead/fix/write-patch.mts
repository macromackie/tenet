import type { Result } from 'effect';
import { buildSubmitTool, decodeSubmission } from '../find/index.mts';
import { buildPatchMessage } from './build-patch-message.mts';
import { PATCH_JOB, PATCH_SUBMIT_TOOL } from './constants.mts';
import { PATCH_INSTRUCTIONS } from './patch-prompt.mts';
import { PatchSubmission } from './patch-submission.mts';
import type { FixContext, FixTarget, Patch } from './types.mts';

/** Input of `writePatch`. */
type WritePatchInput = {
  readonly context: FixContext;
  readonly feedback: readonly string[];
  readonly kept: string;
  readonly target: FixTarget;
};

/** A patch job's outcome: the patch, or why the job failed, and what it cost. */
type WrittenPatch = { readonly costUsd: number; readonly patch: Result.Result<Patch, string> };

/** One lead job, with the read and run tools, that writes the smallest patch for one bug. No edits means no fix. */
export async function writePatch({ context, feedback, kept, target }: WritePatchInput): Promise<WrittenPatch> {
  const submit = buildSubmitTool({ description: 'Submit your patch.', name: PATCH_SUBMIT_TOOL, schema: PatchSubmission });
  const message = buildPatchMessage({ feedback, kept, target });
  const conversation = `lead/fix/${target.contract.name}`;
  const tools = [context.read, context.run];
  const outcome = await context.runAgent({ conversation, fork: true, instructions: PATCH_INSTRUCTIONS, job: PATCH_JOB, message, model: context.model, role: 'lead', submit, tools });
  const patch = decodeSubmission({ outcome, schema: PatchSubmission });

  return { costUsd: outcome.costUsd, patch };
}
