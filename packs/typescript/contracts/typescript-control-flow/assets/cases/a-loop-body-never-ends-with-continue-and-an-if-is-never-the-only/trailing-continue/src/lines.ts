export function lines(rows: readonly string[]): string[] {
  const out: string[] = [];

  for (const row of rows) {
    out.push(row.trim());
    continue;
  }

  return out;
}
