import { posix } from 'node:path';
import { Option } from 'effect';
import { type BuildBaseEnvInput, FILES_LIST } from './command.mts';

/**
 * Build the fixed part of a sandboxed environment: `PATH`, `HOME`, `TMPDIR`, `LANG` and `CI=1`, and `TENET_FILES`
 * when the run has a list of governed files, which lies in the temporary folder.
 */
export function buildBaseEnv({ filesList, home, path, temporaryFolder }: BuildBaseEnvInput): Readonly<Record<string, string>> {
  const base = { CI: '1', HOME: home, LANG: 'C.UTF-8', PATH: path, TMPDIR: temporaryFolder };

  if (Option.isNone(filesList)) {
    return base;
  }

  return { ...base, TENET_FILES: posix.join(temporaryFolder, FILES_LIST) };
}
