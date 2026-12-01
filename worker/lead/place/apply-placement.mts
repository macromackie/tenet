/** Turns an accepted place decision into changes, a new contract, a notes line or a question. */

import { Option } from 'effect';
import type { Contract, DraftClause } from '../../protocol/index.mts';
import { composeContract, type DraftPiece } from '../draft/index.mts';
import { addScopeLine } from './add-scope-line.mts';
import { buildQuestion } from './build-question.mts';
import type { PlaceClauseInput, Placed, PlaceSubmission } from './types.mts';

/** Input of `applyPlacement`. `costUsd` is what the place job cost. */
type ApplyPlacementInput = {
  readonly answer: PlaceSubmission;
  readonly costUsd: number;
  readonly piece: Option.Option<DraftPiece>;
  readonly request: PlaceClauseInput;
};

type ApplyOnInput = ApplyPlacementInput & { readonly clause: DraftClause; readonly contract: Contract };

type ApplyNewInput = ApplyPlacementInput & { readonly clause: DraftClause };

const NOTES_FILE = 'assets/notes.md';

/** Input of `applyAdd`: the fields it reads of `ApplyOnInput`. */
type ApplyAddInput = Pick<ApplyOnInput, 'answer' | 'clause' | 'contract' | 'costUsd' | 'request'>;

/**
 * Adds the stated clause and changes no other clause. Each derived or observed clause it contradicts gets a question,
 * since the higher source stands and a person decides about the lower one.
 */
function applyAdd({ answer, clause, contract, costUsd, request }: ApplyAddInput): Placed {
  const change = { add_clause: clause };

  request.emit({ change, event: 'contract', name: contract.name });

  const lower = contract.clauses.filter((each) => answer.contradicts.includes(each.id));

  for (const held of lower) {
    const question = buildQuestion({ clause: held, path: request.path, reason: answer.reason, sentence: request.sentence });

    request.emit({ contract: contract.name, event: 'question', question });
  }

  return { changes: [change], contract: contract.name, costUsd, placed: 'added' };
}

/** Drafts a new contract for the path that starts with the stated clause. The draft emits its `create` change. */
async function applyNew({ clause, costUsd, piece, request }: ApplyNewInput): Promise<Placed> {
  const required = Option.some(clause);
  const found = Option.getOrThrow(piece);
  const outcome = await composeContract({ ...request, drafted: [], piece: found, required });
  const total = costUsd + outcome.costUsd;

  if ('failed' in outcome) {
    return { costUsd: total, failed: outcome.failed, placed: 'failed' };
  }

  return { composed: outcome.composed, costUsd: total, placed: 'created' };
}

/** Input of `applyScope`: the fields it reads of `ApplyOnInput`. */
type ApplyScopeInput = Pick<ApplyOnInput, 'contract' | 'costUsd' | 'request'>;

/** Returns the contract's notes with the sentence under `## Scope`. Nothing is written. */
function applyScope({ contract, costUsd, request }: ApplyScopeInput): Placed {
  const notes = Option.fromNullOr(contract.notes);
  const text = addScopeLine({ notes, sentence: request.sentence });
  const path = `${contract.dir}/${NOTES_FILE}`;

  return { costUsd, note: { contract: contract.name, notes: text, path }, placed: 'scoped' };
}

/** Input of `applyConflict`: the fields it reads of `ApplyOnInput`. */
type ApplyConflictInput = Pick<ApplyOnInput, 'answer' | 'contract' | 'costUsd' | 'request'>;

/** Asks a person, and emits the question. Nothing in the contract changes. */
function applyConflict({ answer, contract, costUsd, request }: ApplyConflictInput): Placed {
  const held = contract.clauses.find((each) => each.id === answer.clause);
  const found = Option.fromUndefinedOr(held);
  const clause = Option.getOrThrow(found);
  const question = buildQuestion({ clause, path: request.path, reason: answer.reason, sentence: request.sentence });

  request.emit({ contract: contract.name, event: 'question', question });

  return { contract: contract.name, costUsd, placed: 'asked', question };
}

/** The decision was checked, so the contract it names exists for every action but new. */
export async function applyPlacement(input: ApplyPlacementInput): Promise<Placed> {
  const { answer, request } = input;
  const clause: DraftClause = { sentence: request.sentence, source: { by: request.by, on: request.on, type: 'stated' } };
  const named = request.contracts.find((each) => each.name === answer.contract);

  if (answer.action === 'new' || named === undefined) {
    return await applyNew({ ...input, clause });
  }

  const on = { ...input, clause, contract: named };

  switch (answer.action) {
    case 'add': {
      return applyAdd(on);
    }
    case 'scope': {
      return applyScope(on);
    }
    case 'conflict': {
      return applyConflict(on);
    }
  }
}
