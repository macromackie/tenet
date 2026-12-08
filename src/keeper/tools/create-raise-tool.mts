/** The keeper's `raise` tool: raises a question for a person, with options. */
import { Option, Schema } from 'effect';
import { ToolError } from '../../agent/index.mts';
import { type Contract, deriveQuestionId, type Emit, Question, type Tool } from '../../protocol/index.mts';

/**
 * The kinds a keeper may raise. Tenet raises `behavior_change` and `failing_derived` itself, from a verdict, so a
 * keeper submits the verdict instead.
 */
const KEEPER_KINDS = ['disagreement', 'new_clause', 'split', 'unclear_bug'] as const;

const RaisedQuestion = Question.mapFields(({ asked_by: _asked, id: _id, ...fields }) => ({ ...fields, kind: Schema.Literals(KEEPER_KINDS) }));

const decodeArguments = Schema.decodeUnknownOption(RaisedQuestion, { onExcessProperty: 'error' });

const EFFECT = {
  description: 'What choosing the option does: drop the clause, fix the code, note a scope or exception, or restate the clause.',
  oneOf: [
    { additionalProperties: false, properties: { do: { const: 'drop' } }, required: ['do'], type: 'object' },
    { additionalProperties: false, properties: { do: { const: 'fix' } }, required: ['do'], type: 'object' },
    { additionalProperties: false, properties: { do: { const: 'note' }, text: { type: 'string' } }, required: ['do', 'text'], type: 'object' },
    { additionalProperties: false, properties: { do: { const: 'state' }, sentence: { type: 'string' } }, required: ['do', 'sentence'], type: 'object' },
  ],
} as const;

const RAISE_PARAMETERS = {
  additionalProperties: false,
  properties: {
    clause: { description: 'The clause id the question is about, if any.', type: 'string' },
    detail: { type: 'string' },
    kind: {
      description:
        'disagreement: a clause and the code disagree and you cannot tell which is right. unclear_bug: the code may be wrong where no clause decides. new_clause: the code keeps a rule the contract does not state. split: the contract covers two things.',
      enum: KEEPER_KINDS,
      type: 'string',
    },
    line: { minimum: 1, type: 'integer' },
    options: {
      items: {
        additionalProperties: false,
        properties: { effect: EFFECT, key: { type: 'string' }, label: { type: 'string' } },
        required: ['key', 'label', 'effect'],
        type: 'object',
      },
      minItems: 1,
      type: 'array',
    },
    path: { type: 'string' },
    text: { description: 'The question, in one or two sentences.', type: 'string' },
  },
  required: ['kind', 'text', 'options'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

/** Input of `createRaiseTool`. */
type CreateRaiseToolInput = {
  readonly contract: Contract;
  /** None on a tree with a case applied: a question about a case is about code the project does not have. */
  readonly emit: Option.Option<Emit>;
};

/** Creates the `raise` tool of one keeper. Each call emits one `question` event when the question is about the project. */
export function createRaiseTool({ contract, emit }: CreateRaiseToolInput): Tool {
  async function execute(input: { readonly arguments: unknown }): Promise<string> {
    const raised = decodeArguments(input.arguments);

    if (Option.isNone(raised)) {
      throw new ToolError({ message: 'the arguments do not match the raise schema' });
    }

    const id = deriveQuestionId(raised.value);
    const question = { ...raised.value, asked_by: 'keeper', id } as const;

    if (Option.isSome(emit)) {
      emit.value({ contract: contract.name, event: 'question', question });
    }

    return await Promise.resolve(`raised ${id}`);
  }

  return { description: 'Raises a question for a person, with options to choose from.', execute, name: 'raise', parameters: RAISE_PARAMETERS };
}
