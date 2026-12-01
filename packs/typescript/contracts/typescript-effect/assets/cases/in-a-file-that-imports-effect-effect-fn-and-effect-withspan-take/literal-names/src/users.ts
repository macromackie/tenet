import { Effect } from 'effect';

export const load = Effect.fn('Users.load')(function* (id: string) {
  return yield* Effect.succeed(id);
});

export const save = (id: string) => Effect.succeed(id).pipe(Effect.withSpan('Users.save', { attributes: { id } }));
