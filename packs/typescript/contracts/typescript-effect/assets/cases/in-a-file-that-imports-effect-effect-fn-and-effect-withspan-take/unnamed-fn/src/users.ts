import { Effect } from 'effect';

export const load = Effect.fn(function* (id: string) {
  return yield* Effect.succeed(id);
});
