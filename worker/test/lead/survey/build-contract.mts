/** Builds a parsed contract as the CLI would send it, for lead tests. */

import type { Clause, Contract } from '../../../protocol/index.mts';

/** Input of `buildContract`. `governed` lists the project files the contract governs. */
export type BuildContractInput = {
  readonly clauses: readonly Clause[];
  readonly governed: readonly string[];
  readonly governs: readonly string[];
  readonly name: string;
};

/** A contract at the project root with the given clauses, whose document lists every clause sentence. */
export function buildContract({ clauses, governed, governs, name }: BuildContractInput): Contract {
  const headings = clauses.map((clause) => `## ${clause.sentence}`);
  const document = [`---\nname: ${name}\n---`, `# ${name}`, ...headings].join('\n\n');

  return {
    clauses,
    description: `What must stay true of ${name}.`,
    dir: `.contracts/${name}`,
    document,
    governed,
    governs,
    kind: 'function',
    name,
    notes: null,
    pack: null,
    receipt: null,
    scope: '',
    title: name,
  };
}
