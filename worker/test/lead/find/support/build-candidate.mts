/** Builds a candidate bug for lead tests. */

import { Option } from 'effect';
import type { FoundCandidate } from '../../../../lead/index.mts';
import type { Source } from '../../../../protocol/index.mts';
import { buildClause } from './build-clause.mts';
import { buildLeadContract } from './build-lead-contract.mts';

/** Input of `buildCandidate`. */
export type BuildCandidateInput = { readonly found?: FoundCandidate['source']; readonly source: Source };

/** A candidate on the clause "A refund never exceeds its charge.", found by a failing check at `src/refunds.ts:4`. */
export function buildCandidate({ found = 'check', source }: BuildCandidateInput): FoundCandidate {
  const clause = buildClause({ sentence: 'A refund never exceeds its charge.', source });
  const contract = buildLeadContract({ clauses: [clause] });
  const finding = { label: 'rounds up', line: 4, path: 'src/refunds.ts' };
  const input = Option.some('refund(100.5)');

  return { clause, contract, failures: [{ by: 'check', output: 'exit 1\nexpected 100, got 101', run: ['node', 'cap.mjs'] }], findings: [finding], input, source: found };
}
