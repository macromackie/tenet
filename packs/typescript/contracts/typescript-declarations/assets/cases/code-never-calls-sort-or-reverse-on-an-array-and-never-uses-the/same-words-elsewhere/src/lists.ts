// sort() and delete are described here only.
const order = { sort: 'asc', delete: false };
const note = 'call sort() before delete';

export function drop(seen: Set<string>, ids: Map<string, number>, key: string): number {
  seen.delete(key);
  ids.delete(key);

  return order.sort.length + note.length + (order.delete ? 1 : 0);
}

export function sorted(values: readonly number[]): readonly number[] {
  return values.toSorted();
}
