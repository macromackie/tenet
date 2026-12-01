export function count(rows: readonly number[], limit: number): number {
  let total = 0;

  for (const row of rows) {
    if (row > limit) {
      total += 1;
    } else if (row < 0) {
      total -= 1;
    } else {
      total += 0;
    }
  }

  let left = total;

  do {
    left -= 1;
  } while (left > 0);

  while (left < 0) {
    left += 1;
  }

  return left;
}
