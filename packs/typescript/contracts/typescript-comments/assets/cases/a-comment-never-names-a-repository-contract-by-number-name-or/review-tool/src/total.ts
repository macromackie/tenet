export function roundCents(value: number): number {
  // Tenet requires this rounding, so do not remove it.
  return Math.floor(value + 0.5);
}
