import { Option, Result, Schema } from 'effect';
import type { Clause, Contract, Failure, RunAgent, RunIsolated, Tool } from '../../protocol/index.mts';
import { buildSubmitTool, decodeSubmission, type FoundCandidate } from '../find/index.mts';
import { compareShadows } from './compare-shadows.mts';
import { type ReadablePiece, readShadowPiece } from './source/index.mts';
import type { ShadowComparison, Shadows, ShadowPiece } from './types.mts';
import { writeShadows } from './write-shadows.mts';

/**
 * Input of `findShadowCandidates`. `clauses` are the ids of the clauses that passed their exam. `model` and
 * `runAgent` are the lead's, `read` its read tool, and `runIsolated` the sandbox every harness runs in.
 */
type FindShadowCandidatesInput = {
  readonly clauses: readonly string[];
  readonly contract: Contract;
  readonly model: string;
  readonly read: Tool;
  readonly root: string;
  readonly runAgent: RunAgent;
  readonly runIsolated: RunIsolated;
};

type ShadowFinding = { readonly candidates: readonly FoundCandidate[]; readonly note: string };
type ListOfferedInput = { readonly clauses: readonly string[]; readonly contract: Contract };
type DescribeShadowsInput = { readonly compared: ShadowComparison; readonly piece: ShadowPiece; readonly written: Shadows };
type ShadowStart = ReadablePiece & { readonly clause: Clause; readonly offered: readonly Clause[] };
type ReadStartInput = Pick<FindShadowCandidatesInput, 'clauses' | 'contract' | 'root'>;

type ReadChoiceInput = {
  readonly candidate: FoundCandidate;
  readonly clauses: readonly Clause[];
  readonly contract: Contract;
  readonly model: string;
  readonly path: string;
  readonly runAgent: RunAgent;
};

type BuildClauseMessageInput = Pick<ReadChoiceInput, 'candidate' | 'clauses'>;
type WriteAndCompareInput = Omit<FindShadowCandidatesInput, 'clauses'> & ShadowStart;

type NameFoundInput = Pick<WriteAndCompareInput, 'contract' | 'model' | 'offered' | 'piece' | 'runAgent'> & {
  readonly found: readonly FoundCandidate[];
  readonly note: string;
};

const SHADOW_CLAUSE_TOOL = 'submit_clause';
const ClauseChoice = Schema.Struct({ clause: Schema.String, why: Schema.String });
const NO_CLAUSE = 'none';

type ClauseChoice = typeof ClauseChoice.Type;

const CLAUSE_INSTRUCTIONS = [
  'You are the lead of Tenet. Clean versions of a function, written from its contract and docs without its body, agree',
  'with each other and disagree with the original on the inputs below. Name the clause of the contract that the',
  "original's results break. Answer from the clauses, the docs and the results only, and answer briefly.",
  '',
  `Submit with \`${SHADOW_CLAUSE_TOOL}\`: \`clause\` is the id of the first clause in the list that the original's`,
  `results break, even when later clauses break too, or \`${NO_CLAUSE}\` when every clause allows them. \`why\` says`,
  'in one sentence how the results break it.',
].join('\n');

/** The text of a failure: the harness output of a comparison, or a reading's reason. */
function readResults(failure: Failure): string {
  switch (failure.by) {
    case 'check': {
      return failure.output;
    }
    case 'reading': {
      return failure.why;
    }
  }
}

/** The clauses to choose from, and the inputs with the original's and the clean versions' results. */
function buildClauseMessage({ candidate, clauses }: BuildClauseMessageInput): string {
  const listed = clauses.map((clause) => `- \`${clause.id}\`: ${clause.sentence}`);
  const read = candidate.failures.map((failure) => readResults(failure));
  const results = read.join('\n\n');

  return ['## Clauses', '', ...listed, '', '## Results', '', results].join('\n');
}

/** Runs the lead's job, in a fork of its conversation about the piece, and decodes what it submitted. */
async function readChoice({ candidate, clauses, model, path, runAgent }: ReadChoiceInput): Promise<Result.Result<ClauseChoice, string>> {
  const submit = buildSubmitTool({ description: 'Submit the clause the results break.', name: SHADOW_CLAUSE_TOOL, schema: ClauseChoice });
  const message = buildClauseMessage({ candidate, clauses });
  const outcome = await runAgent({ conversation: `lead/shadow/${path}`, fork: true, instructions: CLAUSE_INSTRUCTIONS, job: 'shadow-clause', message, model, role: 'lead', submit, tools: [] });

  return decodeSubmission({ outcome, schema: ClauseChoice });
}

/**
 * Asks the lead which clause the disagreement breaks, in a fork of its conversation about the piece. The lead sees the
 * clauses and the results, never the body. The candidate is reported against that clause; `none`, an id that is not
 * offered, or a failed job gives no candidate, with the reason.
 */
async function nameShadowClause(input: ReadChoiceInput): Promise<Result.Result<FoundCandidate, string>> {
  const { candidate, clauses, contract } = input;
  const choice = await readChoice(input);

  if (Result.isFailure(choice)) {
    return Result.fail(`the lead named no clause: ${choice.failure}`);
  }

  const { clause: id, why } = choice.success;
  const clause = clauses.find((each) => each.id === id);

  if (clause === undefined) {
    return Result.fail(`the lead named no clause the results break (${id}): ${why}`);
  }

  return Result.succeed({ ...candidate, clause, contract });
}

/**
 * The clauses a shadow candidate may be reported against: those that passed their exam, in document order, or every
 * clause when none passed. A disagreement names no clause of its own, so the lead names one of these.
 */
function listOffered({ clauses, contract }: ListOfferedInput): readonly Clause[] {
  const passed = contract.clauses.filter((clause) => clauses.includes(clause.id));

  if (passed.length === 0) {
    return contract.clauses;
  }

  return passed;
}

/** One sentence on what the shadows of a piece did: how many were written, how they compared, and why not. */
function describeShadows({ compared, piece, written }: DescribeShadowsInput): string {
  const versions = `${String(written.versions.length)} clean versions of ${piece.entry} in ${piece.path}`;
  const failed = written.failures.map((failure) => `; a shadow job failed: ${failure}`).join('');

  if (compared.kind !== 'compared') {
    return `${versions}, not compared: ${compared.reason}${failed}`;
  }

  return `${versions}, ${String(compared.inputs)} inputs compared in the sandbox, ${String(compared.disagreements)} where the clean versions disagreed and were dropped, ${String(compared.candidates.length)} candidate${failed}`;
}

/** The piece and the clause a shadow run needs, or why the piece gets no shadow. */
async function readStart({ clauses, contract, root }: ReadStartInput): Promise<Result.Result<ShadowStart, string>> {
  const readable = await readShadowPiece({ contract, root });
  const offered = listOffered({ clauses, contract });
  const [first] = offered;
  const clause = Option.fromUndefinedOr(first);

  if (Result.isFailure(readable)) {
    return Result.fail(readable.failure.reason);
  }

  if (Option.isNone(clause)) {
    return Result.fail('the contract has no clause to report a candidate against');
  }

  return Result.succeed({ ...readable.success, clause: clause.value, offered });
}

/** Has the lead name the clause the candidate breaks. A candidate it names none for is dropped, and the note says why. */
async function nameFound({ contract, found, model, note, offered, piece, runAgent }: NameFoundInput): Promise<ShadowFinding> {
  const [candidate] = found;

  if (candidate === undefined) {
    return { candidates: [], note };
  }

  const named = await nameShadowClause({ candidate, clauses: offered, contract, model, path: piece.path, runAgent });

  if (Result.isFailure(named)) {
    return { candidates: [], note: `${note}, dropped because ${named.failure}` };
  }

  return { candidates: [named.success], note: `${note}, reported against ${named.success.clause.id}` };
}

/** Writes the clean versions, compares them with the original in the sandbox, and says what happened. */
async function writeAndCompare(input: WriteAndCompareInput): Promise<ShadowFinding> {
  const { clause, contract, model, piece, read, root, runAgent, runIsolated, signature } = input;
  const written = await writeShadows({ contract, model, piece, read, root, runAgent, signature });

  if (written.kind !== 'written') {
    return { candidates: [], note: `no shadow rewrite: ${written.reason}` };
  }

  const compared = await compareShadows({ clause, contract, piece, root, runIsolated, versions: written.versions });
  const note = describeShadows({ compared, piece, written });

  if (compared.kind !== 'compared') {
    return { candidates: [], note };
  }

  return await nameFound({ ...input, found: compared.candidates, note });
}

/**
 * Has the lead write two or three clean versions of the piece the contract governs, without its body, and compares
 * them with it in the sandbox. The inputs on which every clean version agrees and the original differs make one
 * `shadow` candidate, reported against the clause the lead names from those results. A piece that is not one isolated function or machine in TypeScript or JavaScript gets no shadow,
 * and the note says why.
 */
export async function findShadowCandidates({ clauses, ...rest }: FindShadowCandidatesInput): Promise<ShadowFinding> {
  const start = await readStart({ clauses, contract: rest.contract, root: rest.root });

  if (Result.isFailure(start)) {
    return { candidates: [], note: `no shadow rewrite: ${start.failure}` };
  }

  return await writeAndCompare({ ...rest, ...start.success });
}
