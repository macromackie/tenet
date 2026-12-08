/** Working on several contracts at once while reporting their events in request order. */
import { Effect } from 'effect';
import type { Emit, Event } from '../../protocol/index.mts';

/** Input of the work on one item. */
export type RunItemInput<Item> = { readonly item: Item };

/** Input of `runInOrder`. */
type RunInOrderInput<Item> = {
  readonly emit: Emit;
  readonly items: readonly Item[];
  readonly maxParallelItems: number;
  readonly runItem: (input: RunItemInput<Item>) => Promise<readonly Event[]>;
};

/** Input of `runOne`. */
type RunOneInput<Item> = { readonly index: number; readonly item: Item };

/**
 * Runs the work on up to `maxParallelItems` items at a time. Each item's events are held until every item before it has been
 * reported, so events come out in the order of `items` whatever order the work finishes in.
 */
export async function runInOrder<Item>({ emit, items, maxParallelItems, runItem }: RunInOrderInput<Item>): Promise<void> {
  const finishedBatches = new Map<number, readonly Event[]>();
  let next = 0;

  function flush(): void {
    for (let events = finishedBatches.get(next); events !== undefined; events = finishedBatches.get(next)) {
      for (const event of events) {
        emit(event);
      }

      finishedBatches.delete(next);

      next += 1;
    }
  }

  async function runOne({ index, item }: RunOneInput<Item>): Promise<void> {
    const events = await runItem({ item });

    finishedBatches.set(index, events);
    flush();
  }

  // oxlint-disable-next-line max-params -- Effect hands the callback the item and its index.
  const all = Effect.forEach(items, (item, index) => Effect.promise(async () => await runOne({ index, item })), {
    concurrency: maxParallelItems,
    discard: true,
  });

  await Effect.runPromise(all);
}
