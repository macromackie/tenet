/** The work of `require`: place the stated clause, then have its keeper sharpen, sit the exam and check it. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Option } from 'effect';
import { placeClause, type Placed, renderClause, type ScopeNote } from '../../lead/index.mts';
import { type Clause, type Contract, type ContractChange, deriveClauseId, type DraftClause, type JobError, type Request } from '../../protocol/index.mts';
import { type Ports, readFailureError, type Selected } from '../ports/index.mts';
import { listProjectFiles } from './list-project-files.mts';
import type { LeadWorkInput } from './open-lead-job.mts';
import { runExamsThenChecks } from './run-exams-then-checks.mts';

/** The lines a clause heading starts below the end of a document: one blank line, then the heading. */
const HEADING_OFFSET = 2;

/** Input of `appendClause`. */
type AppendClauseInput = { readonly clause: DraftClause; readonly contract: Contract };

/** The contract with the clause appended to its clauses and rendered into its document. */
function appendClause({ clause, contract }: AppendClauseInput): Contract {
  const head = contract.document.trimEnd();
  const line = head.split('\n').length + HEADING_OFFSET;
  const section = renderClause({ clause }).join('\n').trimEnd();
  const added: Clause = { id: deriveClauseId({ sentence: clause.sentence }), line, prose: clause.prose ?? '', sentence: clause.sentence, source: clause.source };

  return { ...contract, clauses: [...contract.clauses, added], document: `${head}\n\n${section}\n` };
}

/** Input of `applyClauseChanges`. */
type ApplyClauseChangesInput = { readonly changes: readonly ContractChange[]; readonly contract: Contract };

/** Input of `listAdded`. */
type ListAddedInput = { readonly change: ContractChange };

function listAdded({ change }: ListAddedInput): readonly DraftClause[] {
  if ('add_clause' in change) {
    return [change.add_clause];
  }

  return [];
}

/** Applies `add_clause` changes to the contract in memory for the keeper's brief and the exam. */
function applyClauseChanges({ changes, contract }: ApplyClauseChangesInput): Contract {
  const added = changes.flatMap((change) => listAdded({ change }));
  let current = contract;

  for (const clause of added) {
    current = appendClause({ clause, contract: current });
  }

  return current;
}

/** Input of `requireClause`. */
type RequireClauseInput = LeadWorkInput & { readonly request: Request<'require'> };

/** Input of `writeScopeNote`. */
type WriteScopeNoteInput = { readonly note: ScopeNote; readonly ports: Ports };

/** Writes the notes file with its new `## Scope` line and emits `wrote`. */
async function writeScopeNote({ note, ports }: WriteScopeNoteInput): Promise<void> {
  const file = resolve(ports.root, note.path);
  const folder = dirname(file);

  await mkdir(folder, { recursive: true });
  await writeFile(file, note.notes, 'utf-8');
  ports.emit({ contract: note.contract, event: 'progress', text: 'filed the sentence under ## Scope in the notes' });
  ports.emit({ event: 'wrote', path: note.path });
}

/** Input of `readPlacedContract`. */
type ReadPlacedContractInput = { readonly contracts: readonly Contract[]; readonly placed: Placed };

/**
 * The contract and the clauses to examine after a placement: the added clause in its contract as changed, or every
 * clause of a new contract. None when nothing became a clause.
 */
function readPlacedContract({ contracts, placed }: ReadPlacedContractInput): Option.Option<Selected> {
  if (placed.placed === 'created') {
    const { contract } = placed.composed;

    const ids = contract.clauses.map((clause) => clause.id);

    return Option.some({ contract, ids });
  }

  if (placed.placed !== 'added') {
    return Option.none();
  }

  const found = contracts.find((contract) => contract.name === placed.contract);
  const changed = Option.fromUndefinedOr(found);

  return Option.map(changed, (contract) => {
    const current = applyClauseChanges({ changes: placed.changes, contract });
    const added = current.clauses.at(-1);

    return { contract: current, ids: Option.fromUndefinedOr(added).pipe(Option.map((clause) => clause.id), Option.toArray) };
  });
}

/** Input of `runPlacedExam`. */
type RunPlacedExamInput = Omit<RequireClauseInput, 'home' | 'lead'> & { readonly selected: Selected };

/** Assigns keepers with the placed contract in its new version, then examines and checks its new clauses. */
async function runPlacedExam({ models, ports, request, selected }: RunPlacedExamInput): Promise<void> {
  const others = request.contracts.filter((contract) => contract.name !== selected.contract.name);
  const assigned = models.assignKeepers({ contracts: [...others, selected.contract] });
  const withKeepers = { ...ports, models: Option.some(assigned) };

  await runExamsThenChecks({ feedback: [], listedFirst: [], ports: withKeepers, selected: [selected] });
}

/** Input of `readPlacedError`. */
type ReadPlacedErrorInput = { readonly placed: Placed };

/** The error a placement ends the job with: `bad_request` for a sentence nothing can hold, or the agent failure. */
function readPlacedError({ placed }: ReadPlacedErrorInput): Option.Option<JobError> {
  if (placed.placed === 'invalid') {
    const message = placed.problems.join(' ');

    return Option.some({ code: 'bad_request', message });
  }

  if (placed.placed === 'failed') {
    const error = readFailureError({ failure: placed.failed });

    return Option.some(error);
  }

  return Option.none();
}

/**
 * Places the sentence, which emits the `add_clause` change and a question per contradicted clause, a new contract's `create`, or a
 * question. An exception is filed in the contract's notes. A clause that was added or a contract that was created gets
 * its keeper, which sharpens, sits the exam on each new clause, and checks it on today's code.
 */
export async function requireClause({ home, lead, models, ports, request }: RequireClauseInput): Promise<Option.Option<JobError>> {
  const { by, on, sentence } = request.payload;
  const files = await listProjectFiles({ root: ports.root, stateDirectory: ports.stateDirectory });
  const path = Option.fromNullOr(request.payload.path);
  const placed = await placeClause({ ...lead, by, contracts: request.contracts, files, home, on, path, sentence });

  if (placed.placed === 'scoped') {
    await writeScopeNote({ note: placed.note, ports });
  }

  const target = readPlacedContract({ contracts: request.contracts, placed });

  if (Option.isSome(target)) {
    await runPlacedExam({ models, ports, request, selected: target.value });
  }

  return readPlacedError({ placed });
}
