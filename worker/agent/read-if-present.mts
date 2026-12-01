/** Reads a file that may not exist. */
import { type Cause, Effect, Option } from 'effect';

/** Input of `readIfPresent`: a file system read, already started. */
type ReadIfPresentInput<Value> = { readonly reading: Promise<Value> };

/** Input of `isMissingPath`. */
type IsMissingPathInput = { readonly error: Cause.UnknownError };

/** Whether a file system failure says that the path does not exist. */
function isMissingPath({ error }: IsMissingPathInput): boolean {
  const { cause } = error;

  return cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
}

/** Waits for `reading`, and gives none when its path does not exist. Any other failure fails. */
export async function readIfPresent<Value>({ reading }: ReadIfPresentInput<Value>): Promise<Option.Option<Value>> {
  const attempt = Effect.tryPromise(async () => await reading);
  const found = Effect.map(attempt, (value) => Option.some(value));
  const handled = Effect.catchIf(found, (error) => isMissingPath({ error }), () => Effect.succeedNone);

  return await Effect.runPromise(handled);
}
