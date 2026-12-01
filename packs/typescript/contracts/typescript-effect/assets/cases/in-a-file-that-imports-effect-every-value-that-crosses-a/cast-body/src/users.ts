import { Effect } from 'effect';

interface Body {
  readonly name: string;
}

export const handle = (request: { json: () => Promise<unknown> }) =>
  Effect.gen(function* () {
    const body = (yield* Effect.promise(() => request.json())) as Body;

    return body.name.toUpperCase();
  });
