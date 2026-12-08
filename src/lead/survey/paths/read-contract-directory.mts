/** Where a contract's folder is, which is the one rule every contract the worker makes follows. */

import { isAbsolute, join, relative, sep } from 'node:path';
import { CONTRACTS_FOLDER } from '../constants.mts';

/** Where a run keeps contracts: the project root, the state directory, and whether the run is private. */
export type ContractHome = { readonly isPrivate: boolean; readonly root: string; readonly stateDirectory: string };

/** Input of `readContractDirectory`. `scope` is relative to the root, `''` for the root itself. */
type ReadContractDirectoryInput = { readonly home: ContractHome; readonly name: string; readonly scope: string };

/** The folder of the state directory that mirrors every contract folder of a private run. */
const PRIVATE_FOLDER = 'private';

/**
 * The folder of the contract `name` of `scope`, as the wire names it: `<scope>/.contracts/<name>` in the tree, or
 * with `isPrivate` `<state>/private/<scope>/.contracts/<name>`. That path is relative to the root when the state
 * directory is inside the project, and absolute otherwise, as the CLI names it.
 */
export function readContractDirectory({ home, name, scope }: ReadContractDirectoryInput): string {
  if (!home.isPrivate) {
    return [scope, CONTRACTS_FOLDER, name].filter((part) => part !== '').join('/');
  }

  const absolute = join(home.stateDirectory, PRIVATE_FOLDER, scope, CONTRACTS_FOLDER, name);
  const inside = relative(home.root, absolute);

  if (inside.startsWith('..') || isAbsolute(inside)) {
    return absolute.split(sep).join('/');
  }

  return inside.split(sep).join('/');
}
