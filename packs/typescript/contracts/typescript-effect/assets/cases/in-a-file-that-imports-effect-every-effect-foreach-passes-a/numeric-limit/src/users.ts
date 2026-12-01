import { Effect, pipe } from 'effect';

const LIMIT = 4;

export const doubleAll = (items: readonly number[]) => Effect.forEach(items, (item) => Effect.succeed(item * 2), { concurrency: 8 });

export const tripleAll = (items: readonly number[]) => pipe(items, Effect.forEach((item) => Effect.succeed(item * 3), { concurrency: LIMIT }));
