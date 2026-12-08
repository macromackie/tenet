/** Where a contract's files are on disk. */
import { resolve } from 'node:path';
import type { Contract } from '../../protocol/index.mts';

/** Input of `readContractPath`. `path` is inside the contract's folder, `''` for the folder. `root` is the project root on the host. */
type ReadContractPathInput = { readonly contract: Pick<Contract, 'dir'>; readonly path: string; readonly root: string };

/**
 * The absolute path on the host of `path` in the contract's folder. The wire names the folder relative to the root, or
 * absolute when a private run's state directory lies outside the project, so every reader and writer of a contract's
 * files goes through here.
 */
export function readContractPath({ contract, path, root }: ReadContractPathInput): string {
  return resolve(root, contract.dir, path);
}
