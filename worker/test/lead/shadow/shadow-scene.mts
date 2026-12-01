/** The piece, clause and contract that the shadow tests share. */

import type { ShadowPiece } from '../../../lead/index.mts';
import { buildClause, buildLeadContract } from '../find/index.mts';

/** A function piece that rounds a refund to whole cents. */
export const SHADOW_PIECE: ShadowPiece = { entry: 'floorCents', isIsolated: true, kind: 'function', path: 'src/floor.mts' };

/** The clause the shadow candidates are reported against. */
export const SHADOW_CLAUSE = buildClause({ sentence: 'A refund is rounded down to whole cents.', source: { type: 'observed' } });

/** The contract that governs the piece. */
export const SHADOW_CONTRACT = buildLeadContract({ clauses: [SHADOW_CLAUSE], governed: [SHADOW_PIECE.path] });
