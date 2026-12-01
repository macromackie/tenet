/** A contract as it is in memory after the `add_clause` change `require` emitted. */
import { renderClause } from '../../lead/index.mts';
import { type Clause, type Contract, type ContractChange, deriveClauseId, type DraftClause } from '../../protocol/index.mts';

/** Input of `applyClauseChanges`. */
type ApplyClauseChangesInput = { readonly changes: readonly ContractChange[]; readonly contract: Contract };

/** Input of `appendClause`. */
type AppendClauseInput = { readonly clause: DraftClause; readonly contract: Contract };

/** The lines a clause heading starts below the end of a document: one blank line, then the heading. */
const HEADING_OFFSET = 2;

/** The contract with the clause appended to its clauses and, rendered as the lead renders a draft, to its document. */
function appendClause({ clause, contract }: AppendClauseInput): Contract {
  const head = contract.document.trimEnd();
  const line = head.split('\n').length + HEADING_OFFSET;
  const section = renderClause({ clause }).join('\n').trimEnd();
  const added: Clause = { id: deriveClauseId({ sentence: clause.sentence }), line, prose: clause.prose ?? '', sentence: clause.sentence, source: clause.source };

  return { ...contract, clauses: [...contract.clauses, added], document: `${head}\n\n${section}\n` };
}

/** Input of `listAdded`. */
type ListAddedInput = { readonly change: ContractChange };

/** The clause an `add_clause` change adds, none for any other change. */
function listAdded({ change }: ListAddedInput): readonly DraftClause[] {
  if ('add_clause' in change) {
    return [change.add_clause];
  }

  return [];
}

/**
 * Applies the changes to the contract in memory, for the keeper's brief and the exam: each added clause is appended
 * with its id and heading line. The CLI writes the real `CONTRACT.md` from the same events.
 */
export function applyClauseChanges({ changes, contract }: ApplyClauseChangesInput): Contract {
  const added = changes.flatMap((change) => listAdded({ change }));
  let current = contract;

  for (const clause of added) {
    current = appendClause({ clause, contract: current });
  }

  return current;
}
