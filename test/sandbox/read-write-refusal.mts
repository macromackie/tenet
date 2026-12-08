import { homedir } from 'node:os';
import { join } from 'node:path';
import { Option } from 'effect';
import { readEntry } from 'tenet/cases';

/**
 * What a write into the home folder's `.local/bin` must say inside the sandbox. Where this machine has that toolchain
 * folder, the sandbox shows it read-only. Where it has none, the sandbox shows nothing there.
 */
export async function readWriteRefusal(): Promise<RegExp> {
  const home = homedir();
  const path = join(home, '.local/bin');
  const found = await readEntry({ path, shouldFollow: true });

  if (Option.isSome(found)) {
    return /Read-only file system|Operation not permitted/v;
  }

  return /\.local\/bin\/x': No such file or directory/v;
}
