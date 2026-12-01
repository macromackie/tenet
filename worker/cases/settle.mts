import { Effect, type Result } from 'effect';
import { convertFailure } from './convert-failure.mts';

/** Input of a settle: a function that returns a promise. */
type SettleInput<Value> = Readonly<{ run: () => Promise<Value> }>;

/** Run an async function and settle it as a `Result`, so a rejection becomes a value. */
export async function settle<Value>({ run }: SettleInput<Value>): Promise<Result.Result<Value, Error>> {
  const effect = Effect.tryPromise({ catch: convertFailure, try: run });
  const settled = Effect.result(effect);

  return await Effect.runPromise(settled);
}
