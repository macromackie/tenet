/** The rule that a keeper never grades itself. */

import { type Contract, isPackOwned } from '../protocol/index.mts';
import type { Models } from './types.mts';

/** Input of `isSelfGraded`. `needsReading` is true once the keeper's reading must be examined. */
type IsSelfGradedInput = { readonly contract: Contract; readonly models: Models; readonly needsReading: boolean };

/**
 * True when the examiner model is the keeper's model and that matters. The examiner writes the cases of a stated
 * contract, so equal ids always matter there. A pack contract the project has not edited ships cases written when the
 * pack was built, so equal ids matter there only when the keeper's reading is examined.
 */
export function isSelfGraded({ contract, models, needsReading }: IsSelfGradedInput): boolean {
  if (models.examiner !== models.keeper) {
    return false;
  }

  return !isPackOwned({ contract }) || needsReading;
}
