export function roundCents(value: number): number {
  // Round half up so the total matches the amount printed on the invoice.
  return Math.floor(value + 0.5);
}
