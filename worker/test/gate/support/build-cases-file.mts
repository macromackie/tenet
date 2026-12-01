/** Builds the cases file of the refunds clause for gate tests. */

import type { Case, CasesFile } from '../../../protocol/index.mts';
import { CLAUSE } from './constants.mts';

/** Input of `buildCasesFile`. */
export type BuildCasesFileInput = { readonly cases: readonly Case[] };

/** Wraps cases in a cases file. */
export function buildCasesFile({ cases }: BuildCasesFileInput): CasesFile {
  return { cases, clause: CLAUSE, schema: 'tenet.cases/1' };
}
