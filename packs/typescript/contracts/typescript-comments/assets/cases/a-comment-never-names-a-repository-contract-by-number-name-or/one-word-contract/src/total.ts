export function roundCents(value: number): number {
  // The `rounding` contract requires half up.
  return Math.floor(value + 0.5);
}
