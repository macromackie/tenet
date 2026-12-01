/** The tokens of a parsed glob, as the engine's glob library parses them. */

/** A class's characters from `first` to `last`, both included. A single character has `first` equal to `last`. */
export type ClassRange = { readonly first: string; readonly last: string };

/**
 * One token. A `**` that fills a whole name is recursive: a prefix at the start, a suffix at the end, or a middle
 * between two names. The slash beside it belongs to its token. A `**` anywhere else is two `*`.
 */
export type GlobToken =
  | { readonly branches: readonly (readonly GlobToken[])[]; readonly kind: 'alternates' }
  | { readonly character: string; readonly kind: 'literal' }
  | { readonly isNegated: boolean; readonly kind: 'class'; readonly ranges: readonly ClassRange[] }
  | { readonly kind: 'any' | 'recursive_middle' | 'recursive_prefix' | 'recursive_suffix' | 'zero_or_more' };
