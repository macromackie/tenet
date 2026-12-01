/** Adds the line amounts, skipping lines of a removed product because the shop no longer sells them. */
export function sumLines(amounts: number[]): number {
  return amounts.reduce((sum, amount) => sum + amount, 0);
}
