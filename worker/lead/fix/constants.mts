/** Named constants of the fix loop. */

/** How many patches the lead may write for one bug before the bug is dropped. */
export const MAX_PATCH_ATTEMPTS = 3;

/** How many unchanged lines a diff hunk shows around a change. */
export const DIFF_CONTEXT_LINES = 3;

/** The job name of a patch. */
export const PATCH_JOB = 'patch';

/** The name of the tool a patch job submits with. */
export const PATCH_SUBMIT_TOOL = 'submit_patch';

/** Why a fix kept along the way is dropped at the end. */
export const END_SUITE_REASON = 'the fixed suite failed with every kept fix applied, and this was the last one kept';
