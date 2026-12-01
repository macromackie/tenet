import { Effect } from 'effect';

export const doubleAll = (items: readonly number[]) => Effect.forEach(items, (item) => Effect.succeed(item * 2));

export const tripleAll = (items: readonly number[]) => Effect.forEach(items, (item) => Effect.succeed(item * 3), { discard: true });
