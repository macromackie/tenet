/**
 * Adds the line amounts; the sum of an empty list is 0.
 * @deprecated Use {@link sumCents}, which also accepts a bigint.
 */
export function sumLines(amounts: number[]): number {
  /* The word @returns here is plain text, and this is not a doc comment. */
  return amounts.reduce((sum, amount) => sum + amount, 0);
}

/** Adds the amounts in cents. */
export function sumCents(amounts: number[]): number {
  return sumLines(amounts);
}
