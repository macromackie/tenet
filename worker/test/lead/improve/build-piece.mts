/** Builds pieces for the improve tests, one per weakness tier. */

import { Option } from 'effect';
import type { LoopPiece } from '../../../lead/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import { buildClause, buildLeadContract } from '../find/index.mts';

/** How the piece's one clause is settled: by its receipt entry, with no receipt, or with no contract at all. */
export type Settled = 'no_contract' | 'no_receipt' | 'none' | 'reading' | 'script';

/** Input of `buildPiece`. */
export type BuildPieceInput = { readonly path: string; readonly settled: Settled; readonly size: number };

const CLAUSE = buildClause({ sentence: 'A refund never exceeds its charge.', source: { type: 'observed' } });

type BuildGovernedInput = Omit<BuildPieceInput, 'size'>;

/** The contract of a governed piece, with a receipt that settles its clause as asked. */
function buildGoverned({ path, settled }: BuildGovernedInput): Contract {
  const name = path.replaceAll('/', '-');
  const contract = buildLeadContract({ clauses: [CLAUSE], governed: [path], name });

  switch (settled) {
    case 'no_contract':
    case 'no_receipt': {
      return contract;
    }
    case 'none':
    case 'reading':
    case 'script': {
      const entry = { checks: [], sentence: 'blake3:00', settled_by: settled };

      return { ...contract, receipt: { clauses: { [CLAUSE.id]: entry }, contract: name, schema: 'tenet.receipt/1' } };
    }
  }
}

/** A piece whose one clause is settled as asked, or a piece in no contract. */
export function buildPiece({ path, settled, size }: BuildPieceInput): LoopPiece {
  if (settled === 'no_contract') {
    return { contract: Option.none(), path, size };
  }

  const governed = buildGoverned({ path, settled });
  const contract = Option.some(governed);

  return { contract, path, size };
}
