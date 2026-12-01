export function names(table: Record<string, number>): string[] {
  const out: string[] = [];

  for (const key in table) {
    out.push(key);
  }

  return out;
}
