/** Checking whether a contract governs any file under a parsed set of path targets. */
import type { Contract } from '../../contracts/index.mts';
import { isUnderPath } from './is-under-path.mts';
import type { Targets } from './types.mts';

/** Input of `hasGovernedFileUnderTargets`. */
type HasGovernedFileInput = Readonly<{ contract: Contract; targets: Targets }>;

/** Tells whether `contract` governs any file under one of `targets.paths`. */
export function hasGovernedFileUnderTargets({ contract, targets }: HasGovernedFileInput): boolean {
  return targets.paths.some((path) => contract.governed.some((file) => isUnderPath({ file, path })));
}
