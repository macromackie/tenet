/** Where a contract's files are inside a sandboxed view of the project. */
import { basename, isAbsolute, join, relative } from 'node:path';
import type { Contract } from '../../protocol/index.mts';
import { CONTRACTS_DIRECTORY, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY } from './constants.mts';
import { readContractPath } from './read-contract-path.mts';

/** Input of `readViewContractPath`. `root` is the project root, where the sandbox mounts the view. */
type ReadViewContractPathInput = { readonly contract: Pick<Contract, 'dir' | 'scope'>; readonly path: string; readonly root: string };

/**
 * The absolute path of `path` in the contract's folder as a sandboxed command sees it. A folder inside the project
 * keeps its place. A private folder outside the project is in the view's copy of the state directory's `private/`
 * folder, under the project's default state directory, at `<scope>/.contracts/<name>` as everywhere else.
 */
export function readViewContractPath({ contract, path, root }: ReadViewContractPathInput): string {
  const folder = readContractPath({ contract, path: '', root });
  const inside = relative(root, folder);

  if (!inside.startsWith('..') && !isAbsolute(inside)) {
    return join(folder, path);
  }

  const name = basename(folder);

  return join(root, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY, contract.scope, CONTRACTS_DIRECTORY, name, path);
}
