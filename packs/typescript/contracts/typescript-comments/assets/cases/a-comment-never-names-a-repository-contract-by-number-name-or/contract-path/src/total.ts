export function roundCents(value: number): number {
  // Required by .contracts/004-money-rounding/CONTRACT.md.
  return Math.floor(value + 0.5);
}
