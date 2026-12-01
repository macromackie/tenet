/** Finds which test case a fake was handed, from what the case changes. */

import type { Tree } from '../../../protocol/index.mts';
import { CASE_NAMES } from './case-names.mts';

/** Input of `readCaseName`. */
export type ReadCaseNameInput = { readonly tree: Tree };

/** The name of the built case whose edits or tree the tree carries, or the empty string for the project as it is. */
export function readCaseName({ tree }: ReadCaseNameInput): string {
  if (tree.case === undefined) {
    return '';
  }

  const key = JSON.stringify(tree.case);

  return CASE_NAMES.get(key) ?? '';
}
