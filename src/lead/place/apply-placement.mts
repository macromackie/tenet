/** Turns an accepted place decision into changes, a new contract, a notes line or a question. */

import { Option } from 'effect';
import { type Clause, type Contract, deriveQuestionId, type DraftClause, type Question } from '../../protocol/index.mts';
import { composeContract, type DraftPiece } from '../draft/index.mts';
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
type ApplyAddInput = Pick<ApplyOnInput, 'answer' | 'clause' | 'contract' | 'costUsd' | 'request'>;
type ApplyScopeInput = Pick<ApplyOnInput, 'contract' | 'costUsd' | 'request'>;
type ApplyConflictInput = Pick<ApplyOnInput, 'answer' | 'contract' | 'costUsd' | 'request'>;
type AddScopeLineInput = { readonly notes: Option.Option<string>; readonly sentence: string };
type AppendSectionInput = { readonly line: string; readonly text: string };
type ReadSectionLengthInput = { readonly tail: readonly string[] };
type InsertLineInput = { readonly at: number; readonly line: string; readonly lines: readonly string[] };

type BuildQuestionInput = {
  readonly clause: Clause;
  readonly path: Option.Option<string>;
  readonly reason: string;
  readonly sentence: string;
};

type BuildOptionsInput = Pick<BuildQuestionInput, 'clause' | 'sentence'>;

const NOTES_FILE = 'assets/notes.md';
const SCOPE_HEADING = '## Scope';
const TOP_HEADING = /^#{1,2} /v;
const HELD_SOURCES: ReadonlySet<string> = new Set(['pack', 'stated']);

/** A new `## Scope` section after the rest. */
function appendSection({ line, text }: AppendSectionInput): string {
  const parts = [text, `${SCOPE_HEADING}\n\n${line}`].filter((part) => part !== '');

  return `${parts.join('\n\n')}\n`;
}

/** The number of lines after the heading up to the next heading of level one or two. */
function readSectionLength({ tail }: ReadSectionLengthInput): number {
  const found = tail.findIndex((each) => TOP_HEADING.test(each));

  if (found === -1) {
    return tail.length;
  }

  return found;
}

/** Puts the line after the last non-blank line of the section whose heading is at `at`. */
function insertLine({ at, line, lines }: InsertLineInput): string {
  const tail = lines.slice(at + 1);
  const end = at + 1 + readSectionLength({ tail });
  const last = at + lines.slice(at, end).findLastIndex((each) => each.trim() !== '');
  const before = lines.slice(0, last + 1);
  const after = lines.slice(last + 1);

  if (last === at) {
    return `${[...before, '', line, ...after].join('\n')}\n`;
  }

  return `${[...before, line, ...after].join('\n')}\n`;
}

/**
 * Returns the notes with `- <sentence>` as the last line of the `## Scope` section, which is added at the end when
 * there is none. The sentence is kept byte for byte, and every other line is kept as it was.
 */
function addScopeLine({ notes, sentence }: AddScopeLineInput): string {
  const text = Option.getOrElse(notes, () => '').trimEnd();
  const line = `- ${sentence}`;
  const lines = text.split('\n');
  const at = lines.indexOf(SCOPE_HEADING);

  if (at === -1) {
    return appendSection({ line, text });
  }

  return insertLine({ at, line, lines });
}

/**
 * For a stated or pack clause, nothing was added: yes states the new sentence in its place, and no files the sentence
 * in the notes. For a derived or observed clause, the stated one was added beside it: yes drops the lower clause, and
 * no keeps both and notes that a person kept it.
 */
function buildOptions({ clause, sentence }: BuildOptionsInput): Question['options'] {
  if (HELD_SOURCES.has(clause.source.type)) {
    return [
      { effect: { do: 'state', sentence }, key: 'y', label: 'replace the clause with the required sentence' },
      { effect: { do: 'note', text: sentence }, key: 'n', label: 'keep the clause and file the sentence in the notes' },
    ];
  }

  const kept = `Kept "${clause.sentence}" beside the stated clause "${sentence}".`;

  return [
    { effect: { do: 'drop' }, key: 'y', label: `drop the ${clause.source.type} clause` },
    { effect: { do: 'note', text: kept }, key: 'n', label: 'keep both clauses' },
  ];
}

/** A `disagreement` question asked by the lead. Nothing changes until a person answers. */
function buildQuestion({ clause, path, reason, sentence }: BuildQuestionInput): Question {
  const text = `The required sentence "${sentence}" contradicts the ${clause.source.type} clause "${clause.sentence}".`;
  const kind = 'disagreement';
  const id = deriveQuestionId({ clause: clause.id, kind, text });
  const options = buildOptions({ clause, sentence });
  const question: Question = { asked_by: 'lead', clause: clause.id, detail: reason, id, kind, line: clause.line, options, text };

  if (Option.isNone(path)) {
    return question;
  }

  return { ...question, path: path.value };
}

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

/** Returns the contract's notes with the sentence under `## Scope`. Nothing is written. */
function applyScope({ contract, costUsd, request }: ApplyScopeInput): Placed {
  const notes = Option.fromNullOr(contract.notes);
  const text = addScopeLine({ notes, sentence: request.sentence });
  const path = `${contract.dir}/${NOTES_FILE}`;

  return { costUsd, note: { contract: contract.name, notes: text, path }, placed: 'scoped' };
}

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
