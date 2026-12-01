import { Data, Effect } from 'effect';

export class BadJson extends Data.TaggedError('BadJson')<{ readonly text: string }> {}

export const parse = (text: string): Effect.Effect<unknown, BadJson> =>
  text === '' ? Effect.fail(new BadJson({ text })) : Effect.sync(() => JSON.parse(text) as unknown);
