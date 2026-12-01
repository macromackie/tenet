import { Array as Arr, Order } from 'effect';
import { readPieceTier } from './read-piece-tier.mts';
import type { LoopPiece } from './types.mts';

/** Input of `sortByWeakness`. */
type SortByWeaknessInput = { readonly pieces: readonly LoopPiece[] };

/** A piece with its tier. */
type TieredPiece = { readonly piece: LoopPiece; readonly tier: number };

const BY_TIER = Order.mapInput(Order.Number, (entry: TieredPiece) => entry.tier);
const BY_SIZE = Order.mapInput(Order.Number, (entry: TieredPiece) => entry.piece.size);
const LARGER_FIRST = Order.flip(BY_SIZE);
const BY_PATH = Order.mapInput(Order.String, (entry: TieredPiece) => entry.piece.path);
const WEAKEST_FIRST = Order.combineAll([BY_TIER, LARGER_FIRST, BY_PATH]);

/**
 * Sorts pieces by tier, weakest first. Within a tier the larger file comes first, and equal sizes go by path, so equal
 * inputs give one order.
 */
export function sortByWeakness({ pieces }: SortByWeaknessInput): readonly TieredPiece[] {
  const tiered = pieces.map((piece) => ({ piece, tier: readPieceTier({ piece }) }));

  return Arr.sort(tiered, WEAKEST_FIRST);
}
