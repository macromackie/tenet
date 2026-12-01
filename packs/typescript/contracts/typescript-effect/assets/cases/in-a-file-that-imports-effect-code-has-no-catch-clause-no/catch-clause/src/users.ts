import { Effect } from 'effect';

export function parse(text: string): Effect.Effect<unknown> {
  try {
    return Effect.succeed(JSON.parse(text));
  } catch (error) {
    return Effect.succeed(error);
  }
}
