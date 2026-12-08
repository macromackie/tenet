/** Checks what a place job submits. */

import { Option, Schema } from 'effect';
import { type Contract, deriveClauseId } from '../../protocol/index.mts';
import type { DraftPiece } from '../draft/index.mts';
import { acceptDecoded, listIf, rejectProblems } from '../survey/index.mts';
import type { PlaceSubmission } from './types.mts';

/** Input of `acceptPlace`. `piece` is what the required path names, when a path was given. */
type AcceptPlaceInput = {
  readonly contracts: readonly Contract[];
  readonly piece: Option.Option<DraftPiece>;
  readonly sentence: string;
  readonly value: unknown;
};

type CheckNewInput = Omit<AcceptPlaceInput, 'value'> & { readonly answer: PlaceSubmission };
type CheckOnInput = CheckNewInput & { readonly contract: Contract };
type CheckAddInput = Pick<CheckOnInput, 'answer' | 'contract' | 'sentence'>;
type CheckConflictInput = Pick<CheckOnInput, 'answer' | 'contract'>;

/** The JSON Schema of the place submit tool. */
export const PLACE_PARAMETERS = {
  additionalProperties: false,
  properties: {
    action: { enum: ['add', 'conflict', 'new', 'scope'], type: 'string' },
    clause: { description: 'For conflict: the id of the stated or pack clause it contradicts. Empty otherwise.', type: 'string' },
    contract: { description: 'For add, scope and conflict: the name of an existing contract. Empty for new.', type: 'string' },
    contradicts: {
      description: 'For add: ids of derived or observed clauses of that contract the sentence contradicts. Empty otherwise.',
      items: { type: 'string' },
      type: 'array',
    },
    reason: { description: 'One line: why this contract and this action.', type: 'string' },
  },
  required: ['action', 'clause', 'contract', 'contradicts', 'reason'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

const PlaceAction = Schema.Literals(['add', 'conflict', 'new', 'scope']);
const StringList = Schema.Array(Schema.String);

const PlaceAnswer = Schema.Struct({
  action: PlaceAction,
  clause: Schema.String,
  contract: Schema.String,
  contradicts: StringList,
  reason: Schema.String,
});

const decodeAnswer = Schema.decodeUnknownResult(PlaceAnswer, { onExcessProperty: 'error' });
const DRAFTED_SOURCES: ReadonlySet<string> = new Set(['derived', 'observed']);
const HELD_SOURCES: ReadonlySet<string> = new Set(['pack', 'stated']);
const LINE_BREAK = /[\r\n]/v;

/** A new contract needs a path that holds code, and takes no contract, clause or contradicted clauses. */
function checkNew({ answer, piece }: CheckNewInput): readonly string[] {
  const files = Option.map(piece, (found) => found.files.length);
  const count = Option.getOrElse(files, () => 0);
  const isMissing = Option.isNone(piece);
  const isEmpty = !isMissing && count === 0;

  return [
    ...listIf({ isProblem: isMissing, problem: 'no path was given, so new is not possible: choose add or scope with an existing contract' }),
    ...listIf({ isProblem: isEmpty, problem: 'the path holds no project file, so new is not possible' }),
    ...listIf({ isProblem: answer.contract !== '', problem: 'contract must be empty for new: the new contract is drafted next' }),
  ];
}

/** Contradicted clauses are derived or observed clauses of the contract, and the sentence's id is free. */
function checkAdd({ answer, contract, sentence }: CheckAddInput): readonly string[] {
  const pairs = contract.clauses.map((clause) => [clause.id, clause.source.type] as const);
  const sourceTypes = new Map(pairs);
  const id = deriveClauseId({ sentence });

  const named = answer.contradicts.flatMap((each) => {
    const source = sourceTypes.get(each);
    const isHeld = source !== undefined && HELD_SOURCES.has(source);
    const type = String(source);
    const unknown = listIf({ isProblem: source === undefined, problem: `contradicts names ${each}, which is no clause of ${contract.name}` });
    const held = listIf({ isProblem: isHeld, problem: `contradicts names ${each}, a ${type} clause: choose conflict` });

    return [...unknown, ...held];
  });

  const isTaken = sourceTypes.has(id);
  const taken = listIf({ isProblem: isTaken, problem: `${contract.name} already has a clause with the id ${id}` });

  return [...named, ...taken];
}

/** A conflict names a stated or pack clause of the contract. */
function checkConflict({ answer, contract }: CheckConflictInput): readonly string[] {
  const clause = contract.clauses.find((each) => each.id === answer.clause);
  const type = clause?.source.type ?? '';
  const isDrafted = DRAFTED_SOURCES.has(type);

  return [
    ...listIf({ isProblem: clause === undefined, problem: `clause ${answer.clause} is no clause of ${contract.name}` }),
    ...listIf({ isProblem: isDrafted, problem: `clause ${answer.clause} is ${type}, so it is no conflict: choose add and list it in contradicts` }),
  ];
}

/** The checks that need the chosen contract. */
function checkOn(input: CheckOnInput): readonly string[] {
  switch (input.answer.action) {
    case 'add': {
      return checkAdd(input);
    }
    case 'conflict': {
      return checkConflict(input);
    }
    case 'new':
    case 'scope': {
      return [];
    }
  }
}

/** Checks what every action shares, then what the action itself needs. */
function checkAction(input: CheckNewInput): readonly string[] {
  const { answer, contracts } = input;
  const contract = contracts.find((each) => each.name === answer.contract);
  const isUnknown = answer.action !== 'new' && contract === undefined;
  const isBadReason = answer.reason.trim() === '' || LINE_BREAK.test(answer.reason);

  const shared = [
    ...listIf({ isProblem: isBadReason, problem: 'reason must be one line' }),
    ...listIf({ isProblem: isUnknown, problem: `contract ${answer.contract} is no existing contract: name one shown, or choose new` }),
    ...listIf({ isProblem: answer.action !== 'add' && answer.contradicts.length > 0, problem: 'contradicts must be empty unless the action is add' }),
    ...listIf({ isProblem: answer.action !== 'conflict' && answer.clause !== '', problem: 'clause must be empty unless the action is conflict' }),
  ];

  if (answer.action === 'new') {
    return [...shared, ...checkNew(input)];
  }

  if (contract === undefined) {
    return shared;
  }

  return [...shared, ...checkOn({ ...input, contract })];
}

/** Decodes the decision and checks it against the contracts and the path. Throws `SubmissionRejected` naming every problem. */
export function acceptPlace({ contracts, piece, sentence, value }: AcceptPlaceInput): PlaceSubmission {
  const decoded = decodeAnswer(value);
  const answer = acceptDecoded({ decoded });
  const problems = checkAction({ answer, contracts, piece, sentence });

  rejectProblems({ problems });

  return answer;
}
