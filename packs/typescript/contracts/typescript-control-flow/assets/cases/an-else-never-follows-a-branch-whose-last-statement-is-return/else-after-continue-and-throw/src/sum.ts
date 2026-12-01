export function sum(rows: readonly { n: number; skip: boolean; bad: boolean }[]): number {
  let total = 0;

  for (const row of rows) {
    if (row.skip) {
      total += 0;
      continue;
    } else if (row.bad) {
      throw new Error('bad row');
    }

    total += row.n;
  }

  return total;
}
