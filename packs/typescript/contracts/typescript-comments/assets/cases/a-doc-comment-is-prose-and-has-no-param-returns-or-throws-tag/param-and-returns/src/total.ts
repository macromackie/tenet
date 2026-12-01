/**
 * Adds the line amounts.
 * @param amounts the amounts in cents
 * @returns the sum in cents
 */
export function sumLines(amounts: number[]): number {
  return amounts.reduce((sum, amount) => sum + amount, 0);
}
