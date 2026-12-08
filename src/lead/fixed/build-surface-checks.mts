/** Builds the checks of the fixed surface: every path still exists, and every file keeps its shared names. */

import type { CheckEntry } from '../../protocol/index.mts';
import { MAX_CHECK_ARGUMENTS, MAX_CHECK_FILES, NAMES_SCRIPT, PATHS_SCRIPT } from './constants.mts';
import { readSharedNames } from './read-shared-names.mts';
import { splitChunks } from './split-chunks.mts';
import type { SurfaceReport } from './types.mts';

/** Input of `buildSurfaceChecks`. `files` are the surface files today. */
type BuildSurfaceChecksInput = { readonly files: readonly string[]; readonly root: string };

/** The checks, and what they hold. */
type SurfaceChecks = { readonly checks: readonly CheckEntry[]; readonly report: SurfaceReport };

/**
 * One check for each 1000 paths, and one for each 100 files with shared names. A path check fails when a path is
 * gone. A name check fails when a file no longer has, as a whole word, a name it shared with another file.
 */
export async function buildSurfaceChecks({ files, root }: BuildSurfaceChecksInput): Promise<SurfaceChecks> {
  const named = await readSharedNames({ files, root });
  const pathChunks = splitChunks({ items: files, size: MAX_CHECK_ARGUMENTS });
  const nameChunks = splitChunks({ items: named, size: MAX_CHECK_FILES });
  const pathChecks = pathChunks.map((chunk) => ({ files: {}, run: ['sh', '-c', PATHS_SCRIPT, 'sh', ...chunk] }));

  const nameChecks = nameChunks.map((chunk) => {
    const commandArguments = chunk.flatMap((file) => [file.path, file.names.join(' ')]);

    return { files: {}, run: ['sh', '-c', NAMES_SCRIPT, 'sh', ...commandArguments] };
  });

  const checks = [...pathChecks, ...nameChecks];
  const listed = named.flatMap((file) => file.names);
  const distinctNames = new Set(listed);

  return { checks, report: { checks: checks.length, names: distinctNames.size, pairs: listed.length, paths: files.length } };
}
