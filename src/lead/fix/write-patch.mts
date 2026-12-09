import { type Result, Schema } from 'effect';
import { Edit } from '../../protocol/index.mts';
import { buildSubmitTool, decodeSubmission } from '../find/index.mts';
import type { FixContext, FixTarget, Patch } from './types.mts';

/** Input of `writePatch`. */
type WritePatchInput = {
  readonly context: FixContext;
  readonly feedback: readonly string[];
  readonly kept: string;
  readonly target: FixTarget;
};

type BuildPatchMessageInput = { readonly feedback: readonly string[]; readonly kept: string; readonly target: FixTarget };
type WrittenPatch = { readonly costUsd: number; readonly patch: Result.Result<Patch, string> };

const PATCH_JOB = 'patch';
const PATCH_SUBMIT_TOOL = 'submit_patch';

/** Maximum model requests a patch-writing fix job may spend before aborting without a submission. */
const FIX_MAX_REQUESTS = 20;
const Edits = Schema.Array(Edit);
const PatchSubmission = Schema.Struct({ edits: Edits, summary: Schema.String });

const PATCH_INSTRUCTIONS = [
  'You are the lead of Tenet. A contract says what must stay true of some code, as clauses. The second reader',
  'confirmed that today\'s code violates one clause: it is a bug. Write the smallest patch that fixes it.',
  '',
  'Change only what the fix needs. Keep every name, signature and file path. Do not reformat, rename or refactor.',
  'Never edit existing test files to make the fixed suite pass; fix production code only, or submit no edits if the existing tests explicitly assert the reported behavior.',
  'The patch is kept only when every contract governing a file it touches still holds and the fixed suite passes.',
  'Use the read tool to read the code, and the run tool to run a test or a script in the sandbox.',
  '',
  'Submit with `submit_patch`: `edits` and a one-line `summary`. Each edit is `{ path, find, replace }`. `path` is',
  'relative to the project root. `find` is exact text that occurs once in the file, as it is after earlier edits and',
  'earlier kept fixes; add `line` or `occurrence` to pick one of several matches. Submit no edits when you cannot fix',
  'the bug without breaking something else, and say why in the summary.',
].join('\n');

/** The lines that show the fixes kept so far, when there are any. */
function describeKept(kept: string): readonly string[] {
  if (kept.length === 0) {
    return [];
  }

  return ['Fixes kept earlier in this run, already applied before your edits:', '```diff', kept, '```'];
}

/** The lines that say why earlier patches for this bug were rejected, when there were any. */
function describeFeedback(feedback: readonly string[]): readonly string[] {
  if (feedback.length === 0) {
    return [];
  }

  const numbered = [...feedback.entries()].map(([index, reason]) => `- attempt ${String(index + 1)}: ${reason}`);

  return ['Earlier patches for this bug were rejected:', ...numbered];
}

/** Builds the message of one patch job: the bug, the fixes kept so far, and why earlier patches were rejected. */
function buildPatchMessage({ feedback, kept, target }: BuildPatchMessageInput): string {
  const findings = target.findings.map((finding) => `- ${finding.path}:${String(finding.line)} ${finding.label}`);
  const governed = target.contract.governed.join(', ');

  return [
    `Contract: ${target.contract.name}. It governs: ${governed}`,
    `Violated clause: ${target.clause.sentence}`,
    'Findings:',
    ...findings,
    ...describeKept(kept),
    ...describeFeedback(feedback),
  ].join('\n');
}

/** One lead job, with the read and run tools, that writes the smallest patch for one bug. No edits means no fix. */
export async function writePatch({ context, feedback, kept, target }: WritePatchInput): Promise<WrittenPatch> {
  const submit = buildSubmitTool({ description: 'Submit your patch.', name: PATCH_SUBMIT_TOOL, schema: PatchSubmission });
  const message = buildPatchMessage({ feedback, kept, target });
  const conversation = `lead/fix/${target.contract.name}`;
  const tools = [context.read, context.run];
  const outcome = await context.runAgent({ conversation, fork: true, instructions: PATCH_INSTRUCTIONS, job: PATCH_JOB, maxRequests: FIX_MAX_REQUESTS, message, model: context.model, role: 'lead', submit, tools });
  const patch = decodeSubmission({ outcome, schema: PatchSubmission });

  return { costUsd: outcome.costUsd, patch };
}
