/** Checking whether a relative path lies under a `.contracts` folder. */
import { CONTRACTS_DIRECTORY } from '../constants.mts';

/** Input of `isUnderContracts`. */
type IsUnderContractsInput = Readonly<{ path: string }>;

/** Tells whether a relative path lies under a `.contracts` folder. */
export function isUnderContracts({ path }: IsUnderContractsInput): boolean {
  const segments = path.split('/');

  return segments.includes(CONTRACTS_DIRECTORY);
}
