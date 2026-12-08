/** Selecting every pack contract that governs at least one non-exempt project file. */
import { isGoverned } from '../../protocol/index.mts';
import type { Pack, PackContract, PackExempt } from '../types.mts';
import { isFilePackExempt } from './is-file-exempt.mts';

/** Input of `listApplicableContracts`. */
type ListApplicableInput = {
  readonly chosen: readonly Pack[];
  readonly exemptGlobs: readonly string[];
  readonly files: readonly string[];
  readonly packExempt: readonly PackExempt[];
};

/** One applicable pack contract paired with its owning pack. */
export type ApplicableContract = { readonly contract: PackContract; readonly pack: Pack };

/** List every `(pack, contract)` pair that governs at least one non-exempt file in `files`. */
export function listApplicableContracts({ chosen, exemptGlobs, files, packExempt }: ListApplicableInput): readonly ApplicableContract[] {
  const applicable: ApplicableContract[] = [];

  for (const pack of chosen) {
    for (const contract of pack.contracts) {
      const hasGoverned = files.some(
        (file) =>
          !isFilePackExempt({ contractName: contract.name, exemptGlobs, file, packExempt }) &&
          isGoverned({ governs: contract.governs, path: file }),
      );

      if (hasGoverned) {
        applicable.push({ contract, pack });
      }
    }
  }

  return applicable;
}
