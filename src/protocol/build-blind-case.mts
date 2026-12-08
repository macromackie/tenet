/** A case as a reading, a check or the fixed suite may see it. */

import type { Case } from './clause/index.mts';
import type { BlindCase } from './types.mts';

/** Input of `buildBlindCase`. */
type BuildBlindCaseInput = { readonly case: Case };

/** Keeps only what the case changes, its edits or its tree, and drops its name, kind, expected state and `why`. */
export function buildBlindCase({ case: exam }: BuildBlindCaseInput): BlindCase {
  if (exam.tree !== undefined) {
    return { tree: exam.tree };
  }

  return { edits: exam.edits ?? [] };
}
