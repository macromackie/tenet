/** Testing whether a project file is excluded by `[[exempt]]` or `[[pack.exempt]]`. */
import { isExempt } from '../../protocol/index.mts';
import type { PackExempt } from '../types.mts';

/** Input of `isFilePackExempt`. */
type IsFilePackExemptInput = {
  readonly contractName?: string;
  readonly exemptGlobs: readonly string[];
  readonly file: string;
  readonly packExempt: readonly PackExempt[];
};

/** Tell whether `file` is exempt from pack contracts (or from `contractName` specifically). */
export function isFilePackExempt({ contractName, exemptGlobs, file, packExempt }: IsFilePackExemptInput): boolean {
  if (exemptGlobs.length > 0 && isExempt({ exempt: exemptGlobs, path: file })) {
    return true;
  }

  const applicable = packExempt
    .filter((entry) => entry.contract === undefined || entry.contract === contractName)
    .map((entry) => entry.path);

  return applicable.length > 0 && isExempt({ exempt: applicable, path: file });
}
