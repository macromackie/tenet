export function describe(items: readonly string[], seen: Set<string>, index: Map<string, number>): string {
  if (items.length === 0) {
    return 'empty';
  }

  if (seen.size === 0 || index.size > 0) {
    return `${items.length} items`;
  }

  return items.length > 0 ? 'full' : 'none';
}
