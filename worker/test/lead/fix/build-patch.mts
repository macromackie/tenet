/** Builds a patch job's outcome for the fix loop tests. */

import type { AgentOutcome } from '../../../protocol/index.mts';
import { buildSubmitted } from '../find/index.mts';

/** Input of `buildPatch`. */
export type BuildPatchInput = { readonly find: string; readonly replace: string };

/** A patch submission that replaces `find` with `replace` in the refunds file. */
export function buildPatch({ find, replace }: BuildPatchInput): AgentOutcome {
  return buildSubmitted({ submitted: { edits: [{ find, path: 'src/refunds.ts', replace }], summary: `replace ${find}` } });
}
