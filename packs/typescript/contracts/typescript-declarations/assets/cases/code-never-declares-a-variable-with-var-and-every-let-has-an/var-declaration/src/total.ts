export function total(values: readonly number[]): number {
  var sum = 0;

  for (const value of values) {
    sum += value;
  }

  return sum;
}
