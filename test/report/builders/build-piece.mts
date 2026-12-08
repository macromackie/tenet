/** Builds a `Piece` map row fixture for tests. */
import type { Piece, PieceKind } from 'tenet/report';

/** Input of `buildPiece`. */
type BuildPieceInput = {
  readonly holds: number;
  readonly kind: PieceKind;
  readonly path: string;
  readonly reason?: string;
  readonly split?: Piece['split'];
  readonly unverified: number;
  readonly violated: number;
};

/** Builds a `Piece` map row, omitting `reason` when not provided. */
export function buildPiece({ holds, kind, path, reason, split = [], unverified, violated }: BuildPieceInput): Piece {
  const base: Piece = { holds, kind, path, split, unverified, violated };

  if (reason !== undefined) {
    return { ...base, reason };
  }

  return base;
}
