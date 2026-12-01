import type { Contract, ReceiptEntry } from '../../protocol/index.mts';

/** Input of a test contract: the listed checks of each clause id. */
export type MakeContractInput = Readonly<{
  checks: Readonly<Record<string, readonly (readonly string[])[]>>;
  governed?: readonly string[];
  governs?: readonly string[];
  name?: string;
  scope: string;
}>;

function buildEntry(runs: readonly (readonly string[])[]): ReceiptEntry {
  return { checks: runs.map((run) => ({ files: {}, run })), sentence: 'blake3:00', settled_by: 'script' };
}

/** Build a parsed contract whose receipt lists the given checks, with its folder under the scope. `governed` is relative to the root. */
export function makeContract({ checks, governed = [], governs = ['**'], name = 'rule', scope }: MakeContractInput): Contract {
  const ids = Object.keys(checks);
  const pairs = Object.entries(checks).map(([id, runs]) => [id, buildEntry(runs)] as const);
  // ast-grep-ignore: object-from-entries-typescript -- the receipt format stores its clauses as a plain object.
  const entries = Object.fromEntries(pairs);

  const directory = [scope, '.contracts', name].filter((part) => part.length > 0).join('/');

  return {
    clauses: ids.map((id) => ({ id, line: ids.indexOf(id) + 1, prose: '', sentence: `${id}.`, source: { type: 'observed' } })),
    description: 'A test contract.',
    dir: directory,
    document: '',
    governed,
    governs,
    kind: null,
    name,
    notes: null,
    pack: null,
    receipt: { clauses: entries, contract: name, schema: 'tenet.receipt/1' },
    scope,
    title: 'Rule',
  };
}
