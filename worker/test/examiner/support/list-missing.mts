/** A text check for the examiner tests. */

/** Input of `listMissing`. */
export type ListMissingInput = { readonly expected: readonly string[]; readonly text: string };

/** Lists each expected piece that `text` does not contain, so an empty list means every piece is there. */
export function listMissing({ expected, text }: ListMissingInput): readonly string[] {
  return expected.filter((piece) => !text.includes(piece));
}
