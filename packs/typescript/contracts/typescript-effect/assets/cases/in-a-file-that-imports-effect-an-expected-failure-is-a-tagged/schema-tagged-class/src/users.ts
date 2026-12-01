import { Effect, Schema } from 'effect';

export class Unreachable extends Schema.TaggedError<Unreachable>()('Unreachable', { url: Schema.String }) {}

export const load = (url: string): Effect.Effect<Response, Unreachable> =>
  Effect.tryPromise({ try: () => fetch(url), catch: () => new Unreachable({ url }) });
