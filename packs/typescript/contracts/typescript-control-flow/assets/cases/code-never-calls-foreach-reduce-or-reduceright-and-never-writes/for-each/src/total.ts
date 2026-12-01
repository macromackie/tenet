export function total(rows: readonly number[]): number {
  let sum = 0;

  rows.forEach((row) => {
    sum += row;
  });

  return sum;
}
