export function describe(items: readonly string[], rows: readonly string[]): string {
  const filled = items.length !== 0;
  const present = rows.length >= 1;

  return filled && present ? 'both' : 'one';
}
