/** A small contract for the keepers tests. */
import type { Contract } from '../../../protocol/index.mts';

/** Input of `buildContract`. */
export type BuildContractInput = { readonly name: string };

/** A contract with two clauses in the scope `src` that governs `<name>.ts` and `<name>/**`, with notes and no receipt. */
export function buildContract({ name }: BuildContractInput): Contract {
  return {
    clauses: [
      { id: 'an-empty-batch-returns-an-empty-result', line: 5, prose: '', sentence: 'An empty batch returns an empty result.', source: { type: 'observed' } },
      { id: 'refunds-never-exceed-the-charge', line: 9, prose: '', sentence: 'Refunds never exceed the charge.', source: { type: 'observed' } },
    ],
    description: `The ${name} contract.`,
    dir: `contracts/${name}`,
    document: `# ${name}\n\nThe ${name} document text.\n`,
    governed: [`src/${name}.ts`],
    governs: [`${name}.ts`, `${name}/**`],
    kind: 'function',
    name,
    notes: `## Learned\n\n${name} notes.\n`,
    pack: null,
    receipt: null,
    scope: 'src',
    title: name,
  };
}
