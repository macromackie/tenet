/** Writing `assets/receipt.json` of a contract folder. */
import type { Result } from 'effect';
import type { ContractProblem, Receipt } from '../../vocabulary/index.mts';
import { RECEIPT_FILE } from '../constants.mts';
import { buildAssetFile, writeAssetText } from '../json/index.mts';
import { renderReceipt } from './render-receipt.mts';

/** Input of `writeReceipt`. */
type WriteReceiptInput = Readonly<{ directory: string; receipt: Receipt; root: string }>;

/** Writes `assets/receipt.json` under `directory` with sorted keys and a trailing newline. */
export async function writeReceipt({
  directory,
  receipt,
  root,
}: WriteReceiptInput): Promise<Result.Result<void, ContractProblem>> {
  const file = buildAssetFile({ directory, relative: RECEIPT_FILE, root });
  const text = renderReceipt({ receipt });

  return await writeAssetText({ file, text });
}
