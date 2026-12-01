import { Effect } from 'effect';

export const log = (items: readonly number[], write: (item: number) => void) => {
  items.forEach((item) => write(item));
};

export const doubleAll = (items: readonly number[], concurrency: number) =>
  Effect.forEach(items, (item) => Effect.succeed(item * 2), { concurrency, discard: false });
