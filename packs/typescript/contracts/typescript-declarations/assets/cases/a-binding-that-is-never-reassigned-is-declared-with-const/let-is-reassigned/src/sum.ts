export function sum(values: readonly number[]): number {
  const start = 0;
  let total = start;

  for (const value of values) {
    total += value;
  }

  return total;
}
