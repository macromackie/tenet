/** Sorts items by their path. */

/** Input of `sortByPath`. */
type SortByPathInput<Item extends { readonly path: string }> = { readonly items: readonly Item[] };

/** Returns the items sorted by path in code unit order, which is the same on every machine. */
export function sortByPath<Item extends { readonly path: string }>({ items }: SortByPathInput<Item>): readonly Item[] {
  // oxlint-disable-next-line max-params -- Array sorting hands its comparator two items, and code unit order needs no locale.
  return items.toSorted((left, right) => Number(left.path > right.path) - Number(left.path < right.path));
}
