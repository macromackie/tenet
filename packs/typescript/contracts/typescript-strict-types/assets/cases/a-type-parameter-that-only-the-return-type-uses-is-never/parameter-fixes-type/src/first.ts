export function readFirst<Item>(items: readonly Item[]): Item | undefined {
  return items[0];
}
