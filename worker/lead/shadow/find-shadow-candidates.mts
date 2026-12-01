import { Option, Result } from 'effect';
import type { Clause, Contract, RunAgent, RunIsolated, Tool } from '../../protocol/index.mts';
import type { FoundCandidate } from '../find/index.mts';
import { compareShadows } from './compare-shadows.mts';
import { nameShadowClause } from './name-shadow-clause.mts';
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

/** The shadow candidates of one piece, and one sentence on what the shadows did. */
type ShadowFinding = { readonly candidates: readonly FoundCandidate[]; readonly note: string };

type ListOfferedInput = { readonly clauses: readonly string[]; readonly contract: Contract };

type DescribeShadowsInput = { readonly compared: ShadowComparison; readonly piece: ShadowPiece; readonly written: Shadows };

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

/**
 * What a shadow run starts from: the piece, its signature view, and the clauses a candidate may be reported against.
 * The comparison reports against the first of them until the lead names one.
 */
type ShadowStart = ReadablePiece & { readonly clause: Clause; readonly offered: readonly Clause[] };

/** Input of `readStart`. */
type ReadStartInput = Pick<FindShadowCandidatesInput, 'clauses' | 'contract' | 'root'>;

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

/** Input of `nameFound`. `found` is what the comparison found, and `note` what the shadows did. */
type NameFoundInput = Pick<WriteAndCompareInput, 'contract' | 'model' | 'offered' | 'piece' | 'runAgent'> & {
  readonly found: readonly FoundCandidate[];
  readonly note: string;
};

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

/** Input of `writeAndCompare`. */
type WriteAndCompareInput = Omit<FindShadowCandidatesInput, 'clauses'> & ShadowStart;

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
