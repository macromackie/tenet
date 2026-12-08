/** Counting Unicode scalar values in a string. */

const UNICODE_SCALAR = /./gsv;

/** Input of `countCharacters`. */
type CountCharactersInput = Readonly<{ text: string }>;

/** Counts Unicode scalar values in `text`, matching Rust `str::chars().count()`. */
export function countCharacters({ text }: CountCharactersInput): number {
  const matches = text.match(UNICODE_SCALAR);

  return matches?.length ?? 0;
}
