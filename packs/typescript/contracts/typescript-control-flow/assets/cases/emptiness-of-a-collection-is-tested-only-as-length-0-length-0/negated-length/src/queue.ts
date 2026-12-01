export function describe(items: readonly string[]): string {
  if (!items.length) {
    return 'empty';
  }

  return items.join(',');
}
