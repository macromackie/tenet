/** Choosing the singular or plural English word form for a count. */

/** Input of `chooseForm`. */
type ChooseFormInput = Readonly<{ many: string; number: number; one: string }>;

/** Picks `one` when `number` is 1, else `many`. */
export function chooseForm({ many, number, one }: ChooseFormInput): string {
  if (number === 1) {
    return one;
  }

  return many;
}
