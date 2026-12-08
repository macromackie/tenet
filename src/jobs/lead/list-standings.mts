/** Where each clause of a contract stands before a job decides it, by the rule the engine uses. */
import { Effect } from 'effect';
import { hashBytes, hashCases, readAssetHashes, readContractPath } from '../../cases/index.mts';
import { isCurrent } from '../../gate/index.mts';
import type { Clause, Contract, ReceiptEntry } from '../../protocol/index.mts';

/** A clause with a current, passed exam is `passed`. Any other is unverified for the reason the engine gives it. */
type Standing = 'exam_failed' | 'not_examined' | 'passed' | 'receipt_stale';

/** One clause and where it stands. */
type ClauseStanding = { readonly clause: Clause; readonly standing: Standing };

/** Input of `listStandings`. */
type ListStandingsInput = { readonly contract: Contract; readonly root: string };

/** The clauses are hashed one after another. */
const CLAUSE_CONCURRENCY = 1;

/** Input of `readExamined`. `files` are the hashes of every file under `assets/checks/`. */
type ReadExaminedInput = {
  readonly assets: string;
  readonly clause: Clause;
  readonly entry: ReceiptEntry;
  readonly files: ReadonlyMap<string, string>;
};

/** Where a clause with an exam stands: stale before failed, as the engine orders them. */
async function readExamined({ assets, clause, entry, files }: ReadExaminedInput): Promise<Standing> {
  const bytes = Buffer.from(clause.sentence, 'utf-8');
  const sentence = hashBytes({ bytes });
  const cases = await hashCases({ assets, clause: clause.id });

  if (!isCurrent({ cases, entry, files, sentence })) {
    return 'receipt_stale';
  }

  if (entry.exam?.passed !== true || entry.settled_by === 'none') {
    return 'exam_failed';
  }

  return 'passed';
}

/**
 * Each clause of the contract in document order, with where it stands. A clause whose entry is missing or has no exam
 * is `not_examined`. The gate's rule decides whether an entry with an exam is current, as the engine's does. A clause
 * whose keeper failed the exam, or whose exam settled nothing, is `exam_failed`.
 */
export async function listStandings({ contract, root }: ListStandingsInput): Promise<readonly ClauseStanding[]> {
  const assets = readContractPath({ contract, path: 'assets', root });
  const files = await readAssetHashes({ assets, folders: ['checks'] });

  async function readStanding(clause: Clause): Promise<ClauseStanding> {
    const entry = contract.receipt?.clauses[clause.id];

    if (entry?.exam === undefined) {
      return { clause, standing: 'not_examined' };
    }

    const standing = await readExamined({ assets, clause, entry, files });

    return { clause, standing };
  }

  const listing = Effect.forEach(contract.clauses, (clause) => Effect.promise(async () => await readStanding(clause)), { concurrency: CLAUSE_CONCURRENCY });

  return await Effect.runPromise(listing);
}
