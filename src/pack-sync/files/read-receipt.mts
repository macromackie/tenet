/** Reading `assets/receipt.json` of a contract folder as an `Option<Receipt>`. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Effect, Option, Result, Schema } from 'effect';
import { Receipt } from '../../protocol/index.mts';
import { ASSETS_DIRECTORY, RECEIPT_FILE } from '../constants.mts';

const decodeReceiptSchema = Schema.decodeUnknownResult(Receipt, { onExcessProperty: 'error' });

/** Input of `readReceipt`. */
type ReadReceiptInput = { readonly directory: string; readonly root: string };

type DecodeTextInput = { readonly text: string };

/** Parse and decode receipt JSON text, returning `Option.none()` when invalid. */
function decodeReceiptText({ text }: DecodeTextInput): Option.Option<Receipt> {
  const attempt = Result.try(() => {
    const parsed: unknown = JSON.parse(text);

    return decodeReceiptSchema(parsed);
  });

  if (Result.isSuccess(attempt) && Result.isSuccess(attempt.success)) {
    return Option.some(attempt.success.success);
  }

  return Option.none();
}

/** Map a missing receipt error to `Option.none()`. */
function readMissingReceipt(): Option.Option<string> {
  return Option.none();
}

/** Read `directory/assets/receipt.json`, returning `Option.none()` when absent or invalid. */
export async function readReceipt({ directory, root }: ReadReceiptInput): Promise<Option.Option<Receipt>> {
  const disk = resolve(root, directory, ASSETS_DIRECTORY, RECEIPT_FILE);

  async function tryRead(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const reading = Effect.tryPromise({ catch: readMissingReceipt, try: tryRead });
  const optional = Effect.option(reading);
  const outcome = await Effect.runPromise(optional);

  if (Option.isNone(outcome)) {
    return Option.none();
  }

  return decodeReceiptText({ text: outcome.value });
}
