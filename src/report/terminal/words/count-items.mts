/** Formats a singular or plural count such as `1 clause` or `38 clauses`. */

/** Input of `countItems`. */
type CountItemsInput = { readonly many: string; readonly number: number; readonly one: string };

/** Formats `number` followed by `one` when it equals 1, else `many`. */
export function countItems({ many, number, one }: CountItemsInput): string {
  if (number === 1) {
    return `${String(number)} ${one}`;
  }

  return `${String(number)} ${many}`;
}
