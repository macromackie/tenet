export function roundCents(value: number): number {
  /* Follows the money-rounding contract. */
  return Math.floor(value + 0.5);
}
