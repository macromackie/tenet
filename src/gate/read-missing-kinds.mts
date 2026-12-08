/** The case kinds an exam needs and lacks. */

import type { Case } from '../protocol/index.mts';
import { MUST_HOLD_KINDS } from './constants.mts';
import type { NeededKind } from './types.mts';

/** Input of `readMissingKinds`. */
type ReadMissingKindsInput = { readonly cases: readonly Case[] };

type IsFillingInput = { readonly case: Case; readonly kind: NeededKind };

/** A case fills a needed kind only when its expected answer agrees with its kind. */
function isFilling({ case: exam, kind }: IsFillingInput): boolean {
  if (kind === 'bug') {
    return exam.kind === 'bug' && exam.expected === 'violated';
  }

  if (kind === 'rewrite') {
    return exam.kind === 'rewrite' && exam.expected === 'holds';
  }

  return MUST_HOLD_KINDS.has(exam.kind) && exam.expected === 'holds';
}

/**
 * Lists the needed kinds that no case fills. A case that must hold is of kind `good` or `fix`. An empty list means
 * the exam may run.
 */
export function readMissingKinds({ cases }: ReadMissingKindsInput): readonly NeededKind[] {
  const needed: readonly NeededKind[] = ['must-hold', 'bug', 'rewrite'];

  return needed.filter((kind) => !cases.some((exam) => isFilling({ case: exam, kind })));
}
