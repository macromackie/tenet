/** Writing a pack contract's receipt into the pack source. */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Option } from 'effect';
import type { ReceiptEntry } from '../protocol/index.mts';
import { renderCanonical } from './render-canonical.mts';
import type { ClauseResult, PackContract } from './types.mts';

/** Input of `writeReceipt`. */
type WriteReceiptInput = { readonly contract: PackContract; readonly results: readonly ClauseResult[] };

type ReadPairInput = { readonly result: ClauseResult };

/** The clause's id and entry, or nothing when it has none. */
function readPair({ result }: ReadPairInput): readonly (readonly [string, ReceiptEntry])[] {
  const pair = Option.map(result.entry, (entry) => [result.clause.id, entry] as const);

  return Option.toArray(pair);
}

/**
 * Writes `assets/receipt.json` with every clause's entry, rendered as the CLI renders it. It has no `pack` entry,
 * because sync adds that. Nothing is written when no clause has an entry.
 */
export async function writeReceipt({ contract, results }: WriteReceiptInput): Promise<void> {
  const pairs = results.flatMap((result) => readPair({ result }));

  if (pairs.length === 0) {
    return;
  }

  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps its clauses as a plain object.
  const clauses = Object.fromEntries(pairs);
  const receipt = { clauses, contract: contract.name, schema: 'tenet.receipt/1' };
  const path = join(contract.folder, 'assets/receipt.json');
  const text = renderCanonical(receipt);

  await writeFile(path, text);
}
