export function bounds(values: readonly number[]): [number, number] {
  return [Math.min(...values), Math.max(...values)];
}
