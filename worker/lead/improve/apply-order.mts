import type { LoopPiece } from './types.mts';

/** Input of `applyOrder`. `pieces` are in fallback order. */
type ApplyOrderInput = { readonly order: readonly string[]; readonly pieces: readonly LoopPiece[] };

/**
 * Puts the pieces in the submitted order of paths. A path that names no piece, or names one twice, is ignored, and
 * pieces the order leaves out follow in fallback order.
 */
export function applyOrder({ order, pieces }: ApplyOrderInput): readonly LoopPiece[] {
  const entries = pieces.map((piece) => [piece.path, piece] as const);
  const pathPieces: ReadonlyMap<string, LoopPiece> = new Map(entries);
  const orderedPieces = new Set<LoopPiece>();

  for (const path of order) {
    const piece = pathPieces.get(path);

    if (piece !== undefined) {
      orderedPieces.add(piece);
    }
  }

  const rest = pieces.filter((piece) => !orderedPieces.has(piece));

  return [...orderedPieces, ...rest];
}
