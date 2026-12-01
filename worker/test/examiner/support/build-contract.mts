/** Builds a parsed contract for the examiner tests. */

import { Option } from 'effect';
import { hashBytes } from '../../../cases/index.mts';
import type { Clause, Contract, Receipt, Source } from '../../../protocol/index.mts';
import { GOVERNED, SCOPE } from './constants.mts';

/**
 * Input of `buildContract`. A pack contract names its pack, and any other contract passes the protocol's `null`. A pack
 * contract's receipt records the hash of the document the pack shipped. With `edited` the project changed it since.
 */
export type BuildContractInput = { readonly isEdited?: boolean; readonly pack: Contract['pack']; readonly source: Source };

/** The contract and its one clause. */
export type ContractFixture = { readonly clause: Clause; readonly contract: Contract };

/** Input of `readShippedReceipt`. `shipped` is the document the pack shipped. */
type ReadShippedReceiptInput = { readonly pack: Contract['pack']; readonly shipped: string };

/** The receipt of a pack contract, which records the hash of the document the pack shipped. None without a pack. */
function readShippedReceipt({ pack, shipped }: ReadShippedReceiptInput): Option.Option<Receipt> {
  const bytes = Buffer.from(shipped);
  const document = hashBytes({ bytes });
  const receipt: Receipt = { clauses: {}, contract: 'refunds', pack: { document, name: 'typescript', version: '1' }, schema: 'tenet.receipt/1' };

  return Option.liftPredicate(receipt, () => pack !== null);
}

/** A contract named `refunds` in `packages/billing`, with one clause, `a-refund-never-exceeds-its-charge`. */
export function buildContract({ isEdited = false, pack, source }: BuildContractInput): ContractFixture {
  const sentence = 'A refund never exceeds its charge.';
  const prose = 'A refund is capped at the charge it refunds.';
  const clause: Clause = { id: 'a-refund-never-exceeds-its-charge', line: 7, prose, sentence, source };
  const shippedText = ['---', 'name: refunds', '---', '', '# Refunds', '', `## ${sentence}`, '', prose, ''].join('\n');
  const edit = Option.liftPredicate('Kept by the project.\n', () => isEdited);
  const document = `${shippedText}${Option.getOrElse(edit, () => '')}`;
  const receipt = readShippedReceipt({ pack, shipped: shippedText });

  const contract: Contract = {
    clauses: [clause],
    description: 'What must stay true of refunds.',
    dir: `${SCOPE}/.contracts/refunds`,
    document,
    governed: [GOVERNED],
    governs: ['src/**'],
    kind: 'function',
    name: 'refunds',
    notes: null,
    pack,
    receipt: Option.getOrNull(receipt),
    scope: SCOPE,
    title: 'Refunds',
  };

  return { clause, contract };
}
