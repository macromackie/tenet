/** The clauses a scan examines: those with no exam, a failed exam, or a receipt entry that is not current. */
import { Effect, Option } from 'effect';
import { readContractPath } from '../../cases/index.mts';
import { isExpectedAnswer } from '../../gate/index.mts';
import type { Case, Clause, Contract, ExamResult, GateFeedback } from '../../protocol/index.mts';
import { readCasesFile } from '../exam/index.mts';
import type { Selected } from '../ports/index.mts';
import { listStandings } from './list-standings.mts';

/** Input of `readStoredFailure`. */
type ReadStoredFailureInput = { readonly clause: Clause; readonly contract: Contract; readonly root: string };

/**
 * The first case the clause's last exam failed: its name, its kind from the cases file, and the answers given. None
 * when no result failed or the cases file no longer names the case. An exam case never carries `why`.
 */
async function readStoredFailure({ clause, contract, root }: ReadStoredFailureInput): Promise<Option.Option<GateFeedback>> {
  const results = contract.receipt?.clauses[clause.id]?.exam?.results ?? [];
  const found = results.find((result) => !isExpectedAnswer({ result }));
  const failed = Option.fromUndefinedOr(found);
  const path = readContractPath({ contract, path: `assets/cases/${clause.id}.json`, root });
  const file = await readCasesFile({ path });
  const listed = Option.map(file, (read) => read.cases);
  const cases = Option.getOrElse(listed, (): readonly Case[] => []);

  type NameFailureInput = { readonly result: ExamResult };

  function nameFailure({ result }: NameFailureInput): Option.Option<GateFeedback> {
    const exam = cases.find((one) => one.name === result.case);
    const named = Option.fromUndefinedOr(exam);

    return Option.map(named, (one): GateFeedback => ({ case: result.case, clause: clause.id, got: result.got, kind: one.kind }));
  }

  return Option.flatMap(failed, (result) => nameFailure({ result }));
}

/**
 * What a scan examines. `selected` holds every clause without a current, passed exam. `listedFirst` holds the clauses
 * whose entry is only stale, which sit the exam on their listed checks before any sharpen. `feedback` tells the keeper
 * of a failed exam the failure its receipt names.
 */
type ScanExams = {
  readonly feedback: readonly GateFeedback[];
  readonly listedFirst: readonly Selected[];
  readonly selected: readonly Selected[];
};

/** Input of `selectExams`. */
type SelectExamsInput = { readonly contracts: readonly Contract[]; readonly root: string };

/** One contract's share of a scan's exams. */
type ContractExams = { readonly failures: readonly GateFeedback[]; readonly listed: Selected; readonly picked: Selected };

/** At most this many contracts and stored failures are read concurrently. */
const CONCURRENCY = 8;

/**
 * Each contract with the clauses that have no current, passed exam, in document order, leaving out contracts with
 * none. Where a clause stands is decided as the engine decides it. A failed exam is sharpened on its stored failure,
 * and a stale entry sits the exam again first.
 */
export async function selectExams({ contracts, root }: SelectExamsInput): Promise<ScanExams> {
  async function readContractExams(contract: Contract): Promise<ContractExams> {
    const standings = await listStandings({ contract, root });
    const failed = standings.filter(({ standing }) => standing === 'exam_failed');
    const storing = Effect.forEach(failed, ({ clause }) => Effect.promise(async () => await readStoredFailure({ clause, contract, root })), { concurrency: CONCURRENCY });
    const stored = await Effect.runPromise(storing);
    const picked = standings.filter(({ standing }) => standing !== 'passed').map(({ clause }) => clause.id);
    const listed = standings.filter(({ standing }) => standing === 'receipt_stale').map(({ clause }) => clause.id);

    return { failures: stored.flatMap((one) => Option.toArray(one)), listed: { contract, ids: listed }, picked: { contract, ids: picked } };
  }

  const reading = Effect.forEach(contracts, (contract) => Effect.promise(async () => await readContractExams(contract)), { concurrency: CONCURRENCY });
  const read = await Effect.runPromise(reading);
  const selected = read.map(({ picked }) => picked).filter(({ ids }) => ids.length > 0);

  return { feedback: read.flatMap(({ failures }) => failures), listedFirst: read.map(({ listed }) => listed), selected };
}
