/** The failure a clause's receipt names, as the gate's feedback tells it to the keeper. */
import { Option } from 'effect';
import { readContractPath } from '../../cases/index.mts';
import { isExpectedAnswer } from '../../gate/index.mts';
import type { Case, Clause, Contract, ExamResult, GateFeedback } from '../../protocol/index.mts';
import { readCasesFile } from '../exam/index.mts';

/** Input of `readStoredFailure`. */
type ReadStoredFailureInput = { readonly clause: Clause; readonly contract: Contract; readonly root: string };

/**
 * The first case the clause's last exam failed: its name, its kind from the cases file, and the answers given. None
 * when no result failed or the cases file no longer names the case. An exam case never carries `why`.
 */
export async function readStoredFailure({ clause, contract, root }: ReadStoredFailureInput): Promise<Option.Option<GateFeedback>> {
  const results = contract.receipt?.clauses[clause.id]?.exam?.results ?? [];
  const found = results.find((result) => !isExpectedAnswer({ result }));
  const failed = Option.fromUndefinedOr(found);
  const path = readContractPath({ contract, path: `assets/cases/${clause.id}.json`, root });
  const file = await readCasesFile({ path });
  const listed = Option.map(file, (read) => read.cases);
  const cases = Option.getOrElse(listed, (): readonly Case[] => []);

  // The input of `nameFailure`.
  type NameFailureInput = { readonly result: ExamResult };

  function nameFailure({ result }: NameFailureInput): Option.Option<GateFeedback> {
    const exam = cases.find((one) => one.name === result.case);
    const named = Option.fromUndefinedOr(exam);

    return Option.map(named, (one): GateFeedback => ({ case: result.case, clause: clause.id, got: result.got, kind: one.kind }));
  }

  return Option.flatMap(failed, (result) => nameFailure({ result }));
}
