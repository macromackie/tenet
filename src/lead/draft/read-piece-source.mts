/** Reads the piece's own source for a draft prompt, within the per-file and per-prompt bounds. */

import { readShownFiles, type ShownFile } from '../survey/index.mts';
import { MAX_DRAFT_FILE_BYTES, MAX_SOURCE_BYTES } from './constants.mts';

/** Input of `readPieceSource`. `files` are the piece's files, relative to `root`. */
type ReadPieceSourceInput = { readonly files: readonly string[]; readonly root: string };

/** Files past the prompt bound are named, so the model can read them with its `read` tool. */
export async function readPieceSource({ files, root }: ReadPieceSourceInput): Promise<readonly ShownFile[]> {
  const read = await readShownFiles({ files, maxFileBytes: MAX_DRAFT_FILE_BYTES, root });
  const kept: ShownFile[] = [];
  let used = 0;

  for (const file of read) {
    used += file.text.length;

    if (used <= MAX_SOURCE_BYTES) {
      kept.push(file);
    } else {
      kept.push({ ...file, text: '(not shown: the prompt is full. Call read for this file.)' });
    }
  }

  return kept;
}
