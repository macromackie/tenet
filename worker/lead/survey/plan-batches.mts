/** Splits the surveyed files into survey jobs, folder by folder, each within the file and byte bounds. */

import { MAX_BATCH_BYTES, MAX_BATCH_FILES, MAX_FILE_BYTES } from './constants.mts';
import { readFolder, sortByPath } from './paths/index.mts';
import type { Batch } from './types.mts';

/** A file and its size in bytes. */
export type SizedFile = { readonly bytes: number; readonly path: string };

/** Input of `planBatches`. */
type PlanBatchesInput = { readonly files: readonly SizedFile[] };

type Chunk = { readonly bytes: number; readonly paths: readonly string[] };

type SplitFolderInput = { readonly files: readonly SizedFile[]; readonly folder: string };

type ReadDepthKeyInput = { readonly folder: string };

type CanAddInput = { readonly chunk: Chunk; readonly shown: number };

/** Enough digits for any folder depth, so depth keys sort as numbers. */
const DEPTH_DIGITS = 6;

function canAdd({ chunk, shown }: CanAddInput): boolean {
  return chunk.paths.length < MAX_BATCH_FILES && chunk.bytes + shown <= MAX_BATCH_BYTES;
}

/** Cuts one folder's files into chunks that each fit the bounds. One file always fits, since it is shown cut. */
function splitFolder({ files, folder }: SplitFolderInput): readonly Batch[] {
  const chunks: Chunk[] = [];

  for (const file of files) {
    const shown = Math.min(file.bytes, MAX_FILE_BYTES);
    const last = chunks.at(-1);

    if (last !== undefined && canAdd({ chunk: last, shown })) {
      chunks.splice(-1, 1, { bytes: last.bytes + shown, paths: [...last.paths, file.path] });
    } else {
      chunks.push({ bytes: shown, paths: [file.path] });
    }
  }

  const isWhole = chunks.length === 1;

  return [...chunks.entries()].map(([part, chunk]) => ({ files: chunk.paths, folder, isWhole, part }));
}

/** A key that sorts folders by depth, then by path. The root has depth 0. */
function readDepthKey({ folder }: ReadDepthKeyInput): string {
  const depth = folder.split('/').filter((name) => name !== '').length;
  const digits = String(depth).padStart(DEPTH_DIGITS, '0');

  return `${digits}\u0000${folder}`;
}

/** Plans the survey jobs. Shallow folders come first, so a folder that becomes one piece skips its subfolders. */
export function planBatches({ files }: PlanBatchesInput): readonly Batch[] {
  const sorted = sortByPath({ items: files });
  const byFolder = Map.groupBy(sorted, (file) => readFolder({ path: file.path }));
  const keys = [...byFolder.keys()].map((folder): readonly [string, string] => [readDepthKey({ folder }), folder]);
  const keyedFolders = new Map(keys);
  const ordered = [...keyedFolders.keys()].toSorted();

  return ordered.flatMap((key) => {
    const folder = keyedFolders.get(key) ?? '';
    const inFolder = byFolder.get(folder) ?? [];

    return splitFolder({ files: inFolder, folder });
  });
}
