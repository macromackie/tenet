/** The cases of a complete exam for gate tests. */

import type { Case } from '../../../protocol/index.mts';
import { buildCase } from './build-case.mts';

/** The code as it is, a planted bug, and an equivalent rewrite. */
export function buildStandardCases(): readonly Case[] {
  const bug = { find: 'Math.floor(cents)', path: 'src/refunds.ts', replace: 'Math.ceil(cents)' };
  const rewrite = { find: 'Math.floor(cents)', path: 'src/refunds.ts', replace: 'Math.trunc(cents)' };

  return [
    buildCase({ kind: 'good', name: 'as-is' }),
    buildCase({ edits: [bug], kind: 'bug', name: 'ceil-instead-of-floor' }),
    buildCase({ edits: [rewrite], kind: 'rewrite', name: 'trunc-for-floor' }),
  ];
}
