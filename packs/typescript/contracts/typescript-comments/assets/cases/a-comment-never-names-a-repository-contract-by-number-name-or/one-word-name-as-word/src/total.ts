export function roundCents(value: number): number {
  // Half up keeps the rounding of a sum equal to the sum of its rounded parts on average.
  // A rounding contract with a customer may ask for another mode, which belongs in its own function.
  return Math.floor(value + 0.5);
}
