/** Emits one `piece` event for each piece. */

import { Option } from 'effect';
import type { Emit, Event } from '../../protocol/index.mts';
import type { Piece } from './types.mts';

/** Input of `emitPieces`. */
type EmitPiecesInput = { readonly emit: Emit; readonly pieces: readonly Piece[] };

type BuildPieceEventInput = { readonly piece: Piece };

/** The event names the path and kind, with the reason when there is one and the split of a mixed piece. */
function buildPieceEvent({ piece }: BuildPieceEventInput): Event {
  const { kind, path, reason, split } = piece;
  const base = { event: 'piece', kind, path } as const;

  if (Option.isNone(reason)) {
    return base;
  }

  if (split.length === 0) {
    return { ...base, reason: reason.value };
  }

  return { ...base, reason: reason.value, split };
}

/** Emits the pieces in order. */
export function emitPieces({ emit, pieces }: EmitPiecesInput): void {
  for (const piece of pieces) {
    const event = buildPieceEvent({ piece });

    emit(event);
  }
}
