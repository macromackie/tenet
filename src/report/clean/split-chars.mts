/** Splits a string into individual Unicode scalar values (code points). */

/** Input of `splitChars`. */
type SplitCharsInput = { readonly text: string };

/** Returns an array of Unicode scalar values in `text`, matching Rust's `str::chars()`. */
export function splitChars({ text }: SplitCharsInput): readonly string[] {
  const characters: string[] = [];

  for (const character of text) {
    characters.push(character);
  }

  return characters;
}
