import type { Case } from '../../../protocol/index.mts';

/** The clause every red team exam examines. */
export const CLAUSE = 'a-refund-never-exceeds-its-charge';

/** The governed file of the refunds project, relative to its root. */
export const REFUNDS_PATH = 'src/refunds.ts';

/** The governed code as it is: correct. */
export const REFUNDS_SOURCE = 'export function refund(charge: number, amount: number): number {\n  return Math.min(charge, amount);\n}\n';

/** The planted bug takes the larger of the two. */
export const BUG_EDIT = { find: 'Math.min(charge, amount)', path: REFUNDS_PATH, replace: 'Math.max(charge, amount)' } as const;

/** The equivalent rewrite caps with a comparison. */
export const REWRITE_EDIT = { find: 'Math.min(charge, amount)', path: REFUNDS_PATH, replace: 'amount > charge ? charge : amount' } as const;

/** Where the cases file of the refunds clause lives, relative to the project root. */
export const CASES_PATH = `.contracts/refunds/assets/cases/${CLAUSE}.json`;

/** The code as it is, the planted bug and the equivalent rewrite, as a cases file holds them. */
export const REFUNDS_CASES: readonly Case[] = [
  { edits: [], expected: 'holds', kind: 'good', name: 'as-is', why: 'The code as it is.' },
  { edits: [BUG_EDIT], expected: 'violated', kind: 'bug', name: 'max-for-min', why: 'The refund takes the larger amount.' },
  { edits: [REWRITE_EDIT], expected: 'holds', kind: 'rewrite', name: 'compare', why: 'The cap written as a comparison.' },
];

/** Results of a check that catches the planted bug and holds on correct code, by case name. */
export const CATCHES_BUG = { 'as-is': 'holds', compare: 'holds', 'max-for-min': 'violated' } as const;
