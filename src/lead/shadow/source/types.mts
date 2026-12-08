/** Types of reading source text: where tokens, groups and statements end, and the steps of a walk. */

/** Where a token that starts at a position ends. `code` means no comment or literal starts there. */
export type TokenEnd = { readonly end: number; readonly kind: 'comment' | 'literal' } | { readonly kind: 'code' } | { readonly kind: 'open' };

/** Where a bracket group or a statement ends, or `open` when the text ends first or a bracket does not match. */
export type GroupEnd = { readonly end: number; readonly kind: 'closed' } | { readonly kind: 'open' };

/** One code character of a walk, with the last code character before it. */
export type CodeChar = { readonly after: string; readonly char: string; readonly index: number };

/** A walk that goes on from `index`, with the last code character before it. */
export type NextMove = { readonly after: string; readonly index: number; readonly kind: 'next' };

/** The next step of a walk: go on, or stop with where the walk ended. */
export type Move = NextMove | { readonly end: GroupEnd; readonly kind: 'done' };

/** What a walk does at each code character, and where it ends when the text runs out. */
export type Rule = { readonly decide: (input: CodeChar) => Move; readonly endAt: (index: number) => GroupEnd };
