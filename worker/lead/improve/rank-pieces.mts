import { MIN_PIECES_TO_RANK, TIER_RANKED } from './constants.mts';
import { orderByLikelyBug } from './order-by-likely-bug.mts';
import { sortByWeakness } from './sort-by-weakness.mts';
import type { LoopPiece, RankContext, RankedPieces } from './types.mts';

/** Input of `rankPieces`. */
type RankPiecesInput = RankContext & { readonly pieces: readonly LoopPiece[] };

/**
 * Ranks pieces weakest first: code in no contract, then pieces with an unverified clause, then pieces with a clause
 * settled by reading, then the rest by how likely a bug is, as one lead job orders them. Within a tier, and when the
 * job fails, the larger file comes first. Equal inputs and equal job outcomes give one order.
 */
export async function rankPieces({ model, pieces, runAgent }: RankPiecesInput): Promise<RankedPieces> {
  const sorted = sortByWeakness({ pieces });
  const weak = sorted.filter((entry) => entry.tier < TIER_RANKED).map((entry) => entry.piece);
  const rest = sorted.filter((entry) => entry.tier === TIER_RANKED).map((entry) => entry.piece);

  if (rest.length < MIN_PIECES_TO_RANK) {
    return { costUsd: 0, pieces: [...weak, ...rest] };
  }

  const ranked = await orderByLikelyBug({ model, pieces: rest, runAgent });

  return { costUsd: ranked.costUsd, pieces: [...weak, ...ranked.pieces] };
}
