import type { CheckEntry, Contract, Receipt } from '../../../protocol/index.mts';

/** Input of a test contract: the listed checks of each clause id, and the scope the contract sits in. */
export type BuildTestContractInput = Readonly<{ checks: Readonly<Record<string, readonly CheckEntry[]>>; scope: string }>;

/** Build the parsed `refunds` contract under `scope`, whose receipt lists the given checks. */
export function buildTestContract({ checks, scope }: BuildTestContractInput): Contract {
  const ids = Object.keys(checks);
  const clauses = [...ids.entries()].map(([index, id]) => ({ id, line: index + 1, prose: '', sentence: `${id}.`, source: { type: 'observed' } as const }));
  const entries = Object.entries(checks).map(([id, listed]) => [id, { checks: listed, sentence: 'blake3:s', settled_by: 'script' }] as const);
  // ast-grep-ignore: object-from-entries-typescript -- the receipt format stores its clauses as a plain object.
  const receipt: Receipt = { clauses: Object.fromEntries(entries), contract: 'refunds', schema: 'tenet.receipt/1' };
  const directory = [scope, '.contracts/refunds'].filter((part) => part.length > 0).join('/');

  return {
    clauses, description: 'Refunds.', dir: directory, document: '', governed: ['src/refunds.ts'], governs: ['**'], kind: null,
    name: 'refunds', notes: null, pack: null, receipt, scope, title: 'Refunds',
  };
}
