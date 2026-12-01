export function lines(rows: readonly string[]): string[] {
  const out: string[] = [];

  for (const row of rows) {
    if (row === '') {
      continue;
    }

    out.push(row.trim());
  }

  return out;
}
