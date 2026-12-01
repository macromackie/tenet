import { Effect, Schema } from 'effect';

const Body = Schema.Struct({ name: Schema.String });

export const handle = (request: { json: () => Promise<unknown> }) =>
  Effect.gen(function* () {
    const raw = yield* Effect.promise(() => request.json());
    const body = yield* Schema.decodeUnknown(Body)(raw);

    return body.name.toUpperCase();
  });
