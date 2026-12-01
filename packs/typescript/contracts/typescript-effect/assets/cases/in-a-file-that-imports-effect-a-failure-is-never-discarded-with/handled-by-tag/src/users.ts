import { Data, Effect } from 'effect';

class Missing extends Data.TaggedError('Missing')<{ readonly id: string }> {}

export const load = (id: string): Effect.Effect<number, Missing> => (id === '' ? Effect.fail(new Missing({ id })) : Effect.succeed(1));

export const count = (id: string) => load(id).pipe(Effect.catchTag('Missing', () => Effect.succeed(0)));
