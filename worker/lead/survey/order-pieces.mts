/** Orders pieces from the leaves of the import graph upward. */

import { Option } from 'effect';
import { ImportWalk } from './import-walk.mts';
import type { KindPiece, Piece } from './types.mts';

/** Input of `orderPieces`. */
type OrderPiecesInput = { readonly pieces: readonly Piece[] };

type ReadPieceLinksInput = { readonly knownPieces: ReadonlyMap<string, Piece>; readonly piece: Piece };

type KeepKindInput = { readonly piece: Option.Option<Piece> };

/** The paths of the pieces this piece imports. An import of an existing contract is no edge of this graph. */
function readPieceLinks({ knownPieces, piece }: ReadPieceLinksInput): readonly string[] {
  return piece.imports.flatMap((link) => {
    if ('piece' in link && knownPieces.has(link.piece)) {
      return [link.piece];
    }

    return [];
  });
}

/** Keeps a piece of the four kinds, which is the only kind that gets a contract. */
function keepKind({ piece }: KeepKindInput): readonly KindPiece[] {
  if (Option.isNone(piece)) {
    return [];
  }

  const { kind } = piece.value;

  switch (kind) {
    case 'exempt':
    case 'mixed': {
      return [];
    }
    case 'boundary':
    case 'function':
    case 'machine':
    case 'package': {
      return [{ ...piece.value, kind }];
    }
  }
}

/**
 * Returns the pieces of the four kinds, each after the pieces it imports. Pieces that import each other form a cycle,
 * which is broken by path order. Pieces with no order between them come in path order.
 */
export function orderPieces({ pieces }: OrderPiecesInput): readonly KindPiece[] {
  const entries = pieces.map((piece): readonly [string, Piece] => [piece.path, piece]);
  const knownPieces = new Map(entries);
  const links = pieces.map((piece): readonly [string, readonly string[]] => [piece.path, readPieceLinks({ knownPieces, piece })]);
  const pieceImports = new Map(links);
  const walk = new ImportWalk({ pieceImports });
  const roots = [...knownPieces.keys()].toSorted();
  const ordered = walk.orderPaths({ roots });

  return ordered.flatMap((path) => {
    const known = knownPieces.get(path);
    const piece = Option.fromUndefinedOr(known);

    return keepKind({ piece });
  });
}
