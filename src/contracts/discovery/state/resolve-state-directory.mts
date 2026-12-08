/** Resolving the project's state directory path (`.tenet` or `TENET_STATE_DIR`). */
import { join, resolve } from 'node:path';
import { Option } from 'effect';
import { STATE_DIRECTORY } from '../constants.mts';
import type { StateDirectory } from '../types.mts';

/** Input of `resolveStateDirectory`. */
type ResolveStateDirectoryInput = Readonly<{
  configured: Option.Option<string>;
  root: string;
}>;

/** Resolves the state directory under `root`: `configured` (resolved against `root` if relative), else `<root>/.tenet`. */
export function resolveStateDirectory({ configured, root }: ResolveStateDirectoryInput): StateDirectory {
  if (Option.isSome(configured)) {
    const path = resolve(root, configured.value);

    return { path };
  }

  return { path: join(root, STATE_DIRECTORY) };
}
