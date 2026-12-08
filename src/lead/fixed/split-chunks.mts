/** Splits a list into chunks of a bounded size. */

/** Input of `splitChunks`. `size` is at least 1. */
type SplitChunksInput<Item> = { readonly items: readonly Item[]; readonly size: number };

/** The items in order, `size` at a time. The last chunk may be shorter, and no items give no chunks. */
export function splitChunks<Item>({ items, size }: SplitChunksInput<Item>): readonly (readonly Item[])[] {
  const count = Math.ceil(items.length / size);
  const indexes = [...Array.from({ length: count }).keys()];
  const starts = indexes.map((index) => index * size);

  return starts.map((start) => items.slice(start, start + size));
}
