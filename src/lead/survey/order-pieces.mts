/** Orders pieces from the leaves of the import graph upward. */

import { Option } from 'effect';
import type { KindPiece, Piece } from './types.mts';

/** Input of `orderPieces`. */
type OrderPiecesInput = { readonly includeMixed?: boolean; readonly pieces: readonly Piece[] };

type ImportWalkInput = { readonly pieceImports: ReadonlyMap<string, readonly string[]> };
type OrderPathsInput = { readonly roots: readonly string[] };
type VisitNodeInput = { readonly node: string };
type ReduceLowInput = { readonly node: string; readonly to: number };
type EnterNodeInput = VisitNodeInput;
type CloseComponentInput = VisitNodeInput;
type ReadPieceLinksInput = { readonly knownPieces: ReadonlyMap<string, Piece>; readonly piece: Piece };
type KeepKindInput = { readonly includeMixed: boolean; readonly piece: Option.Option<Piece> };

/**
 * Tarjan's walk over the import graph of the pieces, which closes every cycle as one component. A component is closed
 * only after every component it imports, so leaves close first. The members of a component are sorted by path, so a
 * cycle is always broken the same way.
 */
class ImportWalk {
  readonly #closedPaths: string[] = [];
  readonly #lowNumbers = new Map<string, number>();
  readonly #nodeNumbers = new Map<string, number>();
  readonly #pieceImports: ReadonlyMap<string, readonly string[]>;
  readonly #stackedPaths = new Set<string>();
  readonly #stack: string[] = [];

  constructor({ pieceImports }: ImportWalkInput) {
    this.#pieceImports = pieceImports;
  }

  /** Walks from each root in the given order, and returns every visited path, leaves first. */
  orderPaths({ roots }: OrderPathsInput): readonly string[] {
    for (const node of roots) {
      if (!this.#nodeNumbers.has(node)) {
        this.#visitNode({ node });
      }
    }

    return [...this.#closedPaths];
  }

  #enterNode({ node }: EnterNodeInput): number {
    const order = this.#nodeNumbers.size;

    this.#nodeNumbers.set(node, order);
    this.#lowNumbers.set(node, order);
    this.#stack.push(node);
    this.#stackedPaths.add(node);

    return order;
  }

  #reduceLow({ node, to }: ReduceLowInput): void {
    const current = this.#lowNumbers.get(node) ?? to;
    const lowest = Math.min(current, to);

    this.#lowNumbers.set(node, lowest);
  }

  #closeComponent({ node }: CloseComponentInput): void {
    const start = this.#stack.lastIndexOf(node);
    const members = this.#stack.splice(start);

    for (const member of members) {
      this.#stackedPaths.delete(member);
    }

    const sorted = members.toSorted();

    this.#closedPaths.push(...sorted);
  }

  #visitNode({ node }: VisitNodeInput): void {
    const order = this.#enterNode({ node });

    for (const next of this.#pieceImports.get(node) ?? []) {
      if (!this.#nodeNumbers.has(next)) {
        this.#visitNode({ node: next });

        const low = this.#lowNumbers.get(next) ?? order;

        this.#reduceLow({ node, to: low });
      } else if (this.#stackedPaths.has(next)) {
        const found = this.#nodeNumbers.get(next) ?? order;

        this.#reduceLow({ node, to: found });
      }
    }

    if (this.#lowNumbers.get(node) === order) {
      this.#closeComponent({ node });
    }
  }
}

/** The paths of the pieces this piece imports. An import of an existing contract is no edge of this graph. */
function readPieceLinks({ knownPieces, piece }: ReadPieceLinksInput): readonly string[] {
  return piece.imports.flatMap((link) => {
    if ('piece' in link && knownPieces.has(link.piece)) {
      return [link.piece];
    }

    return [];
  });
}

/** Keeps a piece of the four kinds, or maps a `mixed` piece to `boundary` when `includeMixed` is enabled (reshape off). */
function keepKind({ includeMixed, piece }: KeepKindInput): readonly KindPiece[] {
  if (Option.isNone(piece)) {
    return [];
  }

  const { kind } = piece.value;

  switch (kind) {
    case 'exempt': {
      return [];
    }
    case 'mixed': {
      if (includeMixed) {
        return [{ ...piece.value, kind: 'boundary' }];
      }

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
 * Returns the pieces of the four kinds (plus `mixed` as `boundary` when `includeMixed` is true), each after the pieces
 * it imports. Pieces that import each other form a cycle, which is broken by path order. Pieces with no order between
 * them come in path order.
 */
export function orderPieces({ includeMixed = false, pieces }: OrderPiecesInput): readonly KindPiece[] {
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

    return keepKind({ includeMixed, piece });
  });
}
