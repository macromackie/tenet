/** Builds a sorted piece of one file, for draft tests. */

import { Option } from 'effect';
import type { KindPiece } from '../../../lead/index.mts';

/** Input of `buildFilePiece`. `links` are the piece's imports. */
export type BuildFilePieceInput = { readonly kind: KindPiece['kind']; readonly links?: KindPiece['imports']; readonly path: string };

/** A piece of one file, with no reason and no split. */
export function buildFilePiece({ kind, links = [], path }: BuildFilePieceInput): KindPiece {
  const reason = Option.none<string>();

  return { files: [path], imports: links, kind, path, reason, split: [] };
}
