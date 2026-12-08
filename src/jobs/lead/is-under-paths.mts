/** Whether a contract governs code under the paths a person named. */
import type { Contract } from '../../protocol/index.mts';

/** Input of `isUnderPaths`. Paths are relative to the project root. */
type IsUnderPathsInput = { readonly contract: Contract; readonly paths: readonly string[] };

/** Paths that name the whole project. */
const WHOLE_PROJECT_PATHS: ReadonlySet<string> = new Set(['', '.']);

/** Tells whether the contract governs a file at or under one of the paths. No path, `.` or `` names the whole project. */
export function isUnderPaths({ contract, paths }: IsUnderPathsInput): boolean {
  const folders = paths.map((path) => path.replace(/\/$/v, ''));

  if (folders.length === 0 || folders.some((folder) => WHOLE_PROJECT_PATHS.has(folder))) {
    return true;
  }

  return contract.governed.some((file) => folders.some((folder) => file === folder || file.startsWith(`${folder}/`)));
}
