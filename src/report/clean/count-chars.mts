/** Counts Unicode scalar values (code points) in a string, matching Rust's `str::chars().count()`. */

/** Input of `countChars`. */
type CountCharsInput = { readonly text: string };

/** Counts the number of Unicode scalar values in `text`. */
export function countChars({ text }: CountCharsInput): number {
  let count = 0;

  for (const character of text) {
    if (character.length > 0) {
      count += 1;
    }
  }

  return count;
}
