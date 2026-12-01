import { Data, Effect } from 'effect';

class BadJson extends Data.TaggedError('BadJson')<{ readonly text: string }> {}

export const parse = (text: string) => Effect.try({ try: () => JSON.parse(text) as unknown, catch: () => new BadJson({ text }) });

export const fetchText = (url: string) => Effect.tryPromise({ try: () => fetch(url), catch: () => new BadJson({ text: url }) });
