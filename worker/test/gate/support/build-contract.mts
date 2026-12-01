/** Builds a parsed contract for gate tests. */

import { Option } from 'effect';
import { hashBytes } from '../../../cases/index.mts';
import type { Clause, Contract, Receipt } from '../../../protocol/index.mts';

/**
 * Input of `buildContract`. A pack contract names its pack, and any other contract passes the protocol's `null`. A pack
 * contract is unedited: its receipt records the hash of its document.
 */
export type BuildContractInput = { readonly pack: Contract['pack'] };

/** A contract named `refunds` with one clause, `a-refund-never-exceeds-its-charge`. */
export function buildContract({ pack }: BuildContractInput): Contract {
  const sentence = 'A refund never exceeds its charge.';
  const clause: Clause = { id: 'a-refund-never-exceeds-its-charge', line: 7, prose: '', sentence, source: { type: 'observed' } };
  const bytes = Buffer.from('');
  const document = hashBytes({ bytes });
  const shipped: Receipt = { clauses: {}, contract: 'refunds', pack: { document, name: 'typescript', version: '1' }, schema: 'tenet.receipt/1' };
  const receipt = Option.liftPredicate(shipped, () => pack !== null);

  return {
    clauses: [clause],
    description: 'What must stay true of refunds.',
    dir: '.contracts/refunds',
    document: '',
    governed: ['src/refunds.ts'],
    governs: ['src/**'],
    kind: 'function',
    name: 'refunds',
    notes: null,
    pack,
    receipt: Option.getOrNull(receipt),
    scope: '',
    title: 'Refunds',
  };
}
