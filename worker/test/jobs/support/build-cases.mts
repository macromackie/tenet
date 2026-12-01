/** The exam cases every clause of a test contract ships. */
import type { CasesFile } from '../../../protocol/index.mts';

/** Input of `buildCases`. */
export type BuildCasesInput = { readonly clause: string };

/** The value file as it is, a bad value, and the same value padded with a space. */
export function buildCases({ clause }: BuildCasesInput): CasesFile {
  const good = { edits: [], expected: 'holds', kind: 'good', name: 'as-is', why: 'The code as it is.' } as const;
  const bug = { edits: [{ find: 'ok', path: 'src/value.txt', replace: 'bad' }], expected: 'violated', kind: 'bug', name: 'bad-value', why: 'A bad value.' } as const;
  const rewrite = { edits: [{ find: 'ok', path: 'src/value.txt', replace: 'ok ' }], expected: 'holds', kind: 'rewrite', name: 'padded', why: 'The same value, padded.' } as const;

  return { cases: [good, bug, rewrite], clause, schema: 'tenet.cases/1' };
}
