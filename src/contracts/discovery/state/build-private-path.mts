/** Building the private contracts root path inside the state directory. */
import { join } from 'node:path';
import { PRIVATE_DIRECTORY } from '../constants.mts';
import type { StateDirectory } from '../types.mts';

/** Input of `buildPrivatePath`. */
type BuildPrivatePathInput = Readonly<{ state: StateDirectory }>;

/** Returns `<state>/private`. */
export function buildPrivatePath({ state }: BuildPrivatePathInput): string {
  return join(state.path, PRIVATE_DIRECTORY);
}
