/** Named constants of the gate. */

import type { Case } from '../protocol/index.mts';

/** How many times a script and a reading are each examined on every case. */
export const EXAM_REPEATS = 3;

/** The output of a check that the runner returned no result for. */
export const MISSING_RUN_OUTPUT = 'the runner returned no result for this check';

/** Why a bug or rewrite case whose edits change nothing is rejected. */
export const UNCHANGED_CASE_WHY = 'its edits leave every file unchanged, so it examines nothing';

/** Why a stale case voids the exam. */
export const STALE_CASE_WHY = 'its edits no longer apply to the code';

/** The prefix of why a rewrite that breaks the fixed suite is rejected. */
export const SUITE_FAILED_WHY = 'the fixed suite fails on this rewrite, so it is not equivalent';

/** The kinds of a case that must hold: correct code, or the repair of a violation present today. */
export const MUST_HOLD_KINDS: ReadonlySet<Case['kind']> = new Set(['fix', 'good']);
