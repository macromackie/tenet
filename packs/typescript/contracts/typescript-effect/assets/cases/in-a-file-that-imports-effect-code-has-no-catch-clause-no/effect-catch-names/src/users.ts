import { Data, Effect } from 'effect';

class Missing extends Data.TaggedError('Missing')<{ readonly id: string }> {}

export const load = (id: string): Effect.Effect<string, Missing> => (id === '' ? Effect.fail(new Missing({ id })) : Effect.succeed(id));

export const safe = (id: string) =>
  load(id).pipe(
    Effect.andThen((value) => Effect.succeed(value.length)),
    Effect.catchTag('Missing', () => Effect.succeed(0)),
  );

export const guard = (reason: Error) => Effect.tryPromise({ try: () => Promise.reject(reason), catch: (cause) => cause });
