/** Building and writing a stamped `assets/receipt.json` when it differs from disk. */
import { resolve } from 'node:path';
import { Effect, Option } from 'effect';
import type { Receipt } from '../../protocol/index.mts';
import { ASSETS_DIRECTORY, RECEIPT_FILE } from '../constants.mts';
import type { FileChange, Pack, PackContract, PackSyncError } from '../types.mts';
import { formatReceipt } from './format-receipt.mts';
import { hashText } from './hash-text.mts';
import { readReceipt } from './read-receipt.mts';
import { writeFileEffect } from './write-file-effect.mts';

/** Input of `syncReceipt`. */
type SyncReceiptInput = {
  readonly contract: PackContract;
  readonly directory: string;
  readonly documentText: string;
  readonly pack: Pack;
  readonly root: string;
};

type DesiredInput = { readonly contract: PackContract; readonly documentText: string; readonly pack: Pack };

/** Build the receipt JSON that should sit at `assets/receipt.json` after syncing `documentText`. */
function buildDesiredReceiptJson({ contract, documentText, pack }: DesiredInput): string {
  const emptyReceipt: Receipt = { clauses: {}, contract: contract.name, schema: 'tenet.receipt/1' };
  const baseReceipt = Option.getOrElse(contract.receipt, () => emptyReceipt);
  const documentDigest = hashText({ text: documentText });
  const receipt: Receipt = { ...baseReceipt, pack: { document: documentDigest, name: pack.name, version: pack.version } };

  return formatReceipt({ receipt });
}

/** Write `assets/receipt.json` if it differs from disk, returning whether it changed. */
export function syncReceipt({ contract, directory, documentText, pack, root }: SyncReceiptInput): Effect.Effect<FileChange, PackSyncError> {
  return Effect.gen(function* () {
    const desiredJson = buildDesiredReceiptJson({ contract, documentText, pack });
    const current = yield* Effect.promise(async () => await readReceipt({ directory, root }));

    if (Option.isSome(current) && formatReceipt({ receipt: current.value }) === desiredJson) {
      return 'unchanged' as const;
    }

    const disk = resolve(root, directory, ASSETS_DIRECTORY, RECEIPT_FILE);
    const shown = `${directory}/${ASSETS_DIRECTORY}/${RECEIPT_FILE}`;

    yield* writeFileEffect({ content: desiredJson, disk, shown });

    return 'changed' as const;
  });
}
