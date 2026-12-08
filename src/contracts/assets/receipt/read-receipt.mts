/** Reading `assets/receipt.json` of a contract folder. */
import { type Option, type Result, Schema } from 'effect';
import { type ContractProblem, Receipt } from '../../vocabulary/index.mts';
import { RECEIPT_FILE } from '../constants.mts';
import { buildAssetFile, readAssetJson } from '../json/index.mts';

/** Input of `readReceipt`. */
type ReadReceiptInput = Readonly<{ directory: string; root: string }>;

const decodeReceipt = Schema.decodeUnknownResult(Receipt, { errors: 'all', onExcessProperty: 'error' });

/** Reads `assets/receipt.json`, returning `Option.none()` when absent or a located `ContractProblem` when invalid. */
export async function readReceipt({
  directory,
  root,
}: ReadReceiptInput): Promise<Result.Result<Option.Option<Receipt>, ContractProblem>> {
  const file = buildAssetFile({ directory, relative: RECEIPT_FILE, root });

  function decodeValue(value: unknown): Result.Result<Receipt, Schema.SchemaError> {
    return decodeReceipt(value);
  }

  return await readAssetJson({ decode: decodeValue, file });
}
