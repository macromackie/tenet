/** Finds the piece a `tenet require` path names. */

import { Option } from 'effect';
import type { Kind } from '../../protocol/index.mts';
import type { DraftPiece } from '../draft/index.mts';
import { buildPathIndex, CONTRACTS_FOLDER, resolvePath } from '../survey/index.mts';

/** Input of `readPathPiece`. `files` is every project file. */
type ReadPathPieceInput = { readonly files: readonly string[]; readonly path: string };

const TRAILING_SLASHES = /\/+$/v;
const LEADING_DOT_SLASH = /^(?:\.\/)+/v;

/**
 * A path that names a folder is a folder piece of the files under it, without contract files. A path that names one
 * file, with or without its extension, is that file's piece. The piece has no kind yet and no imports, and may hold
 * no file when the path names nothing in the project.
 */
export function readPathPiece({ files, path }: ReadPathPieceInput): DraftPiece {
  const index = buildPathIndex({ files });
  const normal = path.replace(LEADING_DOT_SLASH, '').replace(TRAILING_SLASHES, '');
  const matched = resolvePath({ index, path: normal });
  const code = matched.filter((file) => !file.split('/').includes(CONTRACTS_FOLDER));
  const kind = Option.none<Kind>();
  const only = code.at(0);

  if (!index.folders.has(normal) && code.length === 1 && only !== undefined) {
    return { files: code, imports: [], kind, path: only };
  }

  return { files: code, imports: [], kind, path: normal };
}
