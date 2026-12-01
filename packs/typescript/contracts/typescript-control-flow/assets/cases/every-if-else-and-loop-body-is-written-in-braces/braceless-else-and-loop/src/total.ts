export function total(rows: readonly number[], flag: boolean): number {
  let sum = 0;

  for (const row of rows) sum += row;

  let left = rows.length;

  while (left > 0) left -= 1;

  if (flag) {
    sum += 1;
  } else sum -= 1;

  return sum + left;
}
