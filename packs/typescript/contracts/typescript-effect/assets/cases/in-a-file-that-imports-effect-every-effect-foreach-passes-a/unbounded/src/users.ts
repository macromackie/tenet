import { Effect } from 'effect';

export const doubleAll = (items: readonly number[]) => Effect.forEach(items, (item) => Effect.succeed(item * 2), { concurrency: 'unbounded' });
