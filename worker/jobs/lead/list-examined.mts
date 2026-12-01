/** The clauses of a contract that a current, passed exam settles by script, whose listed checks `check` runs. */
import type { Contract } from '../../protocol/index.mts';
import type { Selected } from '../ports/index.mts';
import { listStandings } from './list-standings.mts';

/** Input of `listExamined`. */
type ListExaminedInput = { readonly contract: Contract; readonly root: string };

/** The contract with the clauses whose exam passed and is current, and whose entry is settled by script, in document order. */
export async function listExamined({ contract, root }: ListExaminedInput): Promise<Selected> {
  const standings = await listStandings({ contract, root });
  const settled = standings.filter(({ clause, standing }) => standing === 'passed' && contract.receipt?.clauses[clause.id]?.settled_by === 'script');

  return { contract, ids: settled.map(({ clause }) => clause.id) };
}
