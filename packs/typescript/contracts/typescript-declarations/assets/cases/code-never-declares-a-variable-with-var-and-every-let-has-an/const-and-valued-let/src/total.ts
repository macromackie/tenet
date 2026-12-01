export function total(values: readonly number[]): number {
  const base = 0;
  let sum = base;

  for (let index = 0; index < values.length; index += 1) {
    sum += values[index] ?? 0;
  }

  return sum;
}
