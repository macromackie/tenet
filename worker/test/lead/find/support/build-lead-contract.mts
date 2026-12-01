/** Builds a parsed contract for lead tests. */

import type { Clause, Contract } from '../../../../protocol/index.mts';

/** Input of `buildLeadContract`. */
export type BuildLeadContractInput = {
  readonly clauses: readonly Clause[];
  readonly governed?: readonly string[];
  readonly name?: string;
};

/** A contract with scope at the project root, governing `src/**`. */
export function buildLeadContract({ clauses, governed = ['src/refunds.ts'], name = 'refunds' }: BuildLeadContractInput): Contract {
  return {
    clauses,
    description: 'What must stay true of refunds.',
    dir: `.contracts/${name}`,
    document: `---\nname: ${name}\n---\n\n# Refunds\n`,
    governed,
    governs: ['src/**'],
    kind: 'function',
    name,
    notes: null,
    pack: null,
    receipt: null,
    scope: '',
    title: 'Refunds',
  };
}
