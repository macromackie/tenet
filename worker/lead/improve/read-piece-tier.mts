import { Option } from 'effect';
import type { Contract } from '../../protocol/index.mts';
import { TIER_RANKED, TIER_READING, TIER_UNGOVERNED, TIER_UNVERIFIED } from './constants.mts';
import type { LoopPiece } from './types.mts';

/** Input of `readPieceTier`. */
type ReadPieceTierInput = { readonly piece: LoopPiece };

type ReadSettlementsInput = { readonly contract: Contract };

/** How each clause of the contract is settled. A clause with no receipt entry, or no receipt at all, is `none`. */
function readSettlements({ contract }: ReadSettlementsInput): readonly string[] {
  const entries = contract.receipt?.clauses ?? {};

  return contract.clauses.map((clause) => entries[clause.id]?.settled_by ?? 'none');
}

/**
 * The tier of a piece, weakest first: in no contract, with an unverified clause, with a clause settled by reading, or
 * the rest. A clause whose exam did not pass is settled by nothing, so it counts as unverified.
 */
export function readPieceTier({ piece }: ReadPieceTierInput): number {
  if (Option.isNone(piece.contract)) {
    return TIER_UNGOVERNED;
  }

  const settlements = readSettlements({ contract: piece.contract.value });

  if (settlements.includes('none')) {
    return TIER_UNVERIFIED;
  }

  if (settlements.includes('reading')) {
    return TIER_READING;
  }

  return TIER_RANKED;
}
