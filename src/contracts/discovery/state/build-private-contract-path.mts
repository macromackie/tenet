/** Building the path of a private contract folder inside `<state>/private/`. */
import { join } from 'node:path';
import { CONTRACTS_DIRECTORY } from '../../settings/index.mts';
import type { StateDirectory } from '../types.mts';
import { buildPrivatePath } from './build-private-path.mts';

/** Input of `buildPrivateContractPath`. */
type BuildPrivateContractPathInput = Readonly<{
  name: string;
  scope: string;
  state: StateDirectory;
}>;

/** Returns `<state>/private/<scope>/.contracts/<name>` (omitting `<scope>` when empty). */
export function buildPrivateContractPath({ name, scope, state }: BuildPrivateContractPathInput): string {
  const privateRoot = buildPrivatePath({ state });

  if (scope.length === 0) {
    return join(privateRoot, CONTRACTS_DIRECTORY, name);
  }

  return join(privateRoot, scope, CONTRACTS_DIRECTORY, name);
}
