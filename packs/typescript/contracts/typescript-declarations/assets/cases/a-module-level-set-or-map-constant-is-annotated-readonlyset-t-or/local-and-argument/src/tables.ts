export const UNIQUE: readonly string[] = [...new Set(['a', 'b', 'a'])];

export function unique(values: readonly string[]): number {
  const seen = new Set(values);

  return seen.size;
}

export function lock(table: Record<string, number>): Readonly<Record<string, number>> {
  return Object.freeze(table);
}
