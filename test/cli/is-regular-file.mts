/** Checks asynchronously whether a filesystem path exists and is a regular file. */
import { stat } from 'node:fs/promises';
import { Effect, Option } from 'effect';

function readMissingStat(): Option.Option<never> {
  return Option.none();
}

/** Returns `true` when `target` exists and is a regular file, and `false` otherwise. */
export async function isRegularFile(target: string): Promise<boolean> {
  async function tryStat(): Promise<Awaited<ReturnType<typeof stat>>> {
    return await stat(target);
  }

  const attempt = Effect.tryPromise({ catch: readMissingStat, try: tryStat });
  const optional = Effect.option(attempt);
  const found = await Effect.runPromise(optional);

  return Option.isSome(found) && found.value.isFile();
}
