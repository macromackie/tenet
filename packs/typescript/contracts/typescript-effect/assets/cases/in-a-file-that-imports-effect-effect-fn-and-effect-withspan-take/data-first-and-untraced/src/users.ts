import { Effect } from 'effect';

export const save = (id: string) => Effect.withSpan(Effect.succeed(id), 'Users.save');

export const quick = Effect.fnUntraced(function* (id: string) {
  return yield* Effect.succeed(id);
});
