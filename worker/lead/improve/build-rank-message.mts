import { Option } from 'effect';
import type { LoopPiece } from './types.mts';

/** Input of `buildRankMessage`. */
type BuildRankMessageInput = { readonly pieces: readonly LoopPiece[] };

/** One piece as the ranking job sees it: its path, size and contract, then its clauses. */
function describePiece(piece: LoopPiece): string {
  const size = String(piece.size);

  if (Option.isNone(piece.contract)) {
    return `${piece.path} (${size} bytes, in no contract)`;
  }

  const { clauses, name } = piece.contract.value;
  const sentences = clauses.map((clause) => `  - ${clause.sentence}`);

  return [`${piece.path} (${size} bytes, contract ${name})`, ...sentences].join('\n');
}

/** The ranking job's message: every piece to rank, in fallback order. */
export function buildRankMessage({ pieces }: BuildRankMessageInput): string {
  const described = pieces.map((piece) => describePiece(piece));

  return ['Rank these pieces.', '', ...described].join('\n');
}
