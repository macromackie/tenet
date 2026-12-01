import { Effect } from 'effect';

export class BadJson {
  constructor(readonly text: string) {}
}

export const parse = (text: string): Effect.Effect<unknown, BadJson> =>
  Effect.try({ try: () => JSON.parse(text) as unknown, catch: () => new BadJson(text) });
