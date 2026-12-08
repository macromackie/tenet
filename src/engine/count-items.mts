/** Formatting a count with its singular or plural English noun. */

/** Input of `countItems`. */
type CountItemsInput = Readonly<{ noun: string; number: number }>;

/** Formats a count and its noun, such as `1 clause` or `3 clauses`. */
export function countItems({ noun, number }: CountItemsInput): string {
  if (number === 1) {
    return `1 ${noun}`;
  }

  const shown = number.toString();

  return `${shown} ${noun}s`;
}
