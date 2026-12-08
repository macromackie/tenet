/** The cases a scripted examiner model submits in the examiner tests, with edit paths from the project root. */

import { GOVERNED } from './constants.mts';

/** One submitted case, as the model writes it. */
export type SubmittedCase = {
  readonly edits: readonly { readonly find: string; readonly path: string; readonly replace: string }[];
  readonly kind: 'bug' | 'fix' | 'good' | 'rewrite';
  readonly name: string;
  readonly why: string;
};

/** The code as it is, which keeps the clause. */
export const AS_IS_CASE = { edits: [], kind: 'good', name: 'as-is', why: 'The code as it is caps every refund.' } as const satisfies SubmittedCase;

/** A planted bug: rounding up. */
export const CEIL_BUG_CASE = {
  edits: [{ find: 'Math.floor(cents)', path: GOVERNED, replace: 'Math.ceil(cents)' }],
  kind: 'bug',
  name: 'ceil-instead-of-floor',
  why: 'Rounding up lets a refund exceed its charge by one cent.',
} as const satisfies SubmittedCase;

/** An equivalent rewrite: the cap as a branch. */
export const BRANCH_REWRITE_CASE = {
  edits: [{ find: 'return Math.min(requested, charge);', path: GOVERNED, replace: 'if (requested > charge) {\n    return charge;\n  }\n  return requested;' }],
  kind: 'rewrite',
  name: 'cap-as-branch',
  why: 'The same cap written as a branch keeps every refund within its charge.',
} as const satisfies SubmittedCase;

/** A good case, a bug and a rewrite: a submission the case writer accepts. */
export const STANDARD_CASES = [AS_IS_CASE, CEIL_BUG_CASE, BRANCH_REWRITE_CASE] as const satisfies readonly SubmittedCase[];
