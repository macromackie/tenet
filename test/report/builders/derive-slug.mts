/** Derives a clause id slug from its sentence, matching `derive_slug` in the Rust report tests. */

const NON_ALNUM_PATTERN = /[^a-z0-9]+/v;

/** Input of `deriveSlug`. */
type DeriveSlugInput = { readonly sentence: string };

/** Lowercases `sentence`, splits on non-ASCII-alphanumeric runs, and joins non-empty words with `-`. */
export function deriveSlug({ sentence }: DeriveSlugInput): string {
  const words = sentence
    .toLowerCase()
    .split(NON_ALNUM_PATTERN)
    .filter((word) => word.length > 0);

  return words.join('-');
}
