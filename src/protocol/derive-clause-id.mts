/** The clause id slug, the one rule the CLI and the worker both implement. */

/** The longest clause id. */
const MAX_ID_CHARS = 64;

/** Input of `deriveClauseId`. */
type DeriveClauseIdInput = { readonly sentence: string };

const OUTSIDE_SLUG = /[^a-z0-9]+/gv;
const EDGE_DASHES = /^-+|-+$/gv;

/**
 * Derives a clause id from its sentence: lower-cased, each run of characters outside `[a-z0-9]` made one `-`,
 * `-` trimmed from both ends, and cut to at most 64 characters at a `-` boundary.
 */
export function deriveClauseId({ sentence }: DeriveClauseIdInput): string {
  const slug = sentence.toLowerCase().replaceAll(OUTSIDE_SLUG, '-').replaceAll(EDGE_DASHES, '');

  if (slug.length <= MAX_ID_CHARS) {
    return slug;
  }

  const head = slug.slice(0, MAX_ID_CHARS + 1);
  const boundary = head.lastIndexOf('-');

  if (boundary > 0) {
    return slug.slice(0, boundary);
  }

  return slug.slice(0, MAX_ID_CHARS);
}
