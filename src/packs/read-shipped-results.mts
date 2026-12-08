/** How every clause of a pack contract stands on the receipt the pack source ships. */
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import { hashBytes, hashCases, readAssetHashes } from '../cases/index.mts';
import { isCurrent } from '../gate/index.mts';
import type { ReceiptEntry } from '../protocol/index.mts';
import { readClauseResult } from './read-clause-result.mts';
import { syncContract } from './sync-contract.mts';
import type { ClauseResult, PackClause, PackContract, Synced } from './types.mts';

/** Input of `readShippedResults`. */
type ReadShippedResultsInput = { readonly contract: PackContract };

/** Entries are compared with the synced files one clause at a time. */
const CLAUSE_CONCURRENCY = 1;

type IsEntryCurrentInput = { readonly clause: PackClause; readonly entry: ReceiptEntry; readonly synced: Synced };

/** True when the entry's sentence, check files and cases hashes match the synced contract's files, by the gate's rule. */
async function isEntryCurrent({ clause, entry, synced }: IsEntryCurrentInput): Promise<boolean> {
  const assets = join(synced.root, synced.directory, 'assets');
  const files = await readAssetHashes({ assets, folders: ['checks'] });
  const cases = await hashCases({ assets, clause: clause.id });
  const bytes = Buffer.from(clause.sentence, 'utf-8');
  const sentence = hashBytes({ bytes });

  return isCurrent({ cases, entry, files, sentence });
}

/**
 * Syncs the contract into a fresh project and reads each clause's shipped entry there: missing, not current, failed,
 * or settled. A shipped entry counts only when it is current in a project straight after sync.
 */
export async function readShippedResults({ contract }: ReadShippedResultsInput): Promise<readonly ClauseResult[]> {
  const synced = await syncContract({ contract });

  async function readOne(clause: PackClause): Promise<ClauseResult> {
    const shipped = Option.flatMap(contract.receipt, (receipt) => Option.fromUndefinedOr(receipt.clauses[clause.id]));

    if (Option.isNone(shipped)) {
      return readClauseResult({ clause, entry: shipped, isCurrent: false });
    }

    const current = await isEntryCurrent({ clause, entry: shipped.value, synced });

    return readClauseResult({ clause, entry: shipped, isCurrent: current });
  }

  try {
    const reading = Effect.forEach(contract.clauses, (clause) => Effect.promise(async () => await readOne(clause)), { concurrency: CLAUSE_CONCURRENCY });

    return await Effect.runPromise(reading);
  } finally {
    await synced.dispose();
  }
}
