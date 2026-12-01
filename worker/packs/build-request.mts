/** The `examine` request the pack exam sends the worker for some clauses of one synced pack contract. */
import { Option } from 'effect';
import { hashBytes } from '../cases/index.mts';
import type { Contract, ReceiptEntry, Request } from '../protocol/index.mts';
import type { PackClause, PackContract, Synced } from './types.mts';

/** Input of `buildRequest`. `keeper` is the default keeper model; `ids` are the clauses to examine. */
export type BuildRequestInput = {
  readonly budgetUsd: number;
  readonly contract: PackContract;
  readonly ids: readonly string[];
  readonly keeper: string;
  readonly synced: Synced;
};

/**
 * What the exam records as the examiner. Pack cases were written when the pack was built, so no examiner model takes
 * part, and the gate only needs an id that is not the keeper's.
 */
const PACK_EXAMINER = 'pack';

type BuildClauseInput = { readonly clause: PackClause };

type BuildContractInput = Pick<BuildRequestInput, 'contract' | 'synced'>;

/** Input of `buildSeed`: one clause of the pack, as for `buildClause`. */
type BuildSeedInput = BuildClauseInput;

/** The entry that hands the gate a script clause's shipped check, with no exam yet. The gate hashes its files. */
function buildSeed({ clause }: BuildSeedInput): readonly (readonly [string, ReceiptEntry])[] {
  const bytes = Buffer.from(clause.sentence, 'utf-8');
  const sentence = hashBytes({ bytes });
  const seeded = Option.map(clause.check, (run): readonly [string, ReceiptEntry] => [clause.id, { checks: [{ files: {}, run }], sentence, settled_by: 'none' }]);

  return Option.toArray(seeded);
}

/** The clause as the CLI sends it, without the tool's own `check` field. */
function buildClause({ clause }: BuildClauseInput): Contract['clauses'][number] {
  const { id, line, prose, sentence, source } = clause;

  return { id, line, prose, sentence, source };
}

/** The contract as the CLI sends it once synced: its pack, its document, and a receipt that lists only shipped checks. */
function buildContract({ contract, synced }: BuildContractInput): Contract {
  const clauses = contract.clauses.map((clause) => buildClause({ clause }));
  const seeds = contract.clauses.flatMap((clause) => buildSeed({ clause }));
  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps its clauses as a plain object.
  const seeded = Object.fromEntries(seeds);
  const receipt = { clauses: seeded, contract: contract.name, schema: 'tenet.receipt/1' } as const;
  const pack = `${contract.pack.name}@${contract.pack.version}`;
  const fields = { description: contract.description, governs: contract.governs, name: contract.name, title: contract.title };

  return { ...fields, clauses, dir: synced.directory, document: synced.document, governed: [], kind: null, notes: null, pack, receipt, scope: '' };
}

/**
 * Builds the request: the synced contract, the clauses to examine, no sharpening, and the default keeper model. The
 * lead takes no part; its id is the keeper's so no other model is named.
 */
export function buildRequest({ budgetUsd, contract, ids, keeper, synced }: BuildRequestInput): Request<'examine'> {
  const models = { examiner: PACK_EXAMINER, keeper, lead: keeper };
  const settings = { budget_usd: budgetUsd, models, private: false };
  const payload = { clauses: { [contract.name]: ids }, sharpen: false };
  const wire = buildContract({ contract, synced });

  return { contracts: [wire], job: 'examine', payload, protocol: 1, root: synced.root, settings, state_dir: `${synced.root}/.tenet` };
}
