/** The `answer` job: answers any question about the contract. */
import { Option, Schema } from 'effect';
import type { AgentFailure, Answer, Tool } from '../../protocol/index.mts';
import { buildTools } from './build-tools.mts';
import { runKeeperJob } from './run-keeper-job.mts';
import type { KeeperContext } from './types.mts';

/** Maximum model requests an `answer` job may spend before aborting without a submission. */
const ANSWER_MAX_REQUESTS = 8;

const Evidence = Schema.Struct({ line: Schema.Int, path: Schema.String, text: Schema.String });
const Verdict = Schema.Literals(['depends', 'no', 'yes']);
const Clauses = Schema.Array(Schema.String);
const EvidenceLines = Schema.Array(Evidence);
const OptionalSuggestion = Schema.OptionFromOptionalKey(Schema.String);
const OptionalVerdict = Schema.OptionFromOptionalKey(Verdict);

const AnswerSubmission = Schema.Struct({
  clauses: Clauses,
  evidence: EvidenceLines,
  suggestion: OptionalSuggestion,
  text: Schema.String,
  verdict: OptionalVerdict,
});

type AnswerSubmission = typeof AnswerSubmission.Type;

const decodeSubmission = Schema.decodeUnknownOption(AnswerSubmission, { onExcessProperty: 'error' });

const ANSWER_PARAMETERS = {
  additionalProperties: false,
  properties: {
    clauses: { description: 'The clause ids the answer rests on.', items: { type: 'string' }, type: 'array' },
    evidence: {
      items: {
        additionalProperties: false,
        properties: { line: { minimum: 1, type: 'integer' }, path: { type: 'string' }, text: { type: 'string' } },
        required: ['path', 'line', 'text'],
        type: 'object',
      },
      type: 'array',
    },
    suggestion: { description: 'What to do next, if anything.', type: 'string' },
    text: { description: 'The answer, in a few sentences.', type: 'string' },
    verdict: { description: 'Leave out when the question is not a yes-or-no question.', enum: ['yes', 'no', 'depends'], type: 'string' },
  },
  required: ['text', 'clauses', 'evidence'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

async function acceptAnswer(): Promise<string> {
  return await Promise.resolve('submitted');
}

const ANSWER_SUBMIT = {
  description: 'Submits the answer.',
  execute: acceptAnswer,
  name: 'submit_answer',
  parameters: ANSWER_PARAMETERS,
} as const satisfies Tool;

type ReadAnswerInput = { readonly submission: AnswerSubmission };

/** The answer in the shape the lead and the person read, with absent fields left out. */
function readAnswer({ submission }: ReadAnswerInput): Answer {
  const { clauses, evidence, text } = submission;
  const suggestion = Option.map(submission.suggestion, (value) => ({ suggestion: value }));
  const verdict = Option.map(submission.verdict, (value) => ({ verdict: value }));
  const suggested = Option.getOrElse(suggestion, () => ({}));
  const judged = Option.getOrElse(verdict, () => ({}));

  return { clauses, evidence, text, ...suggested, ...judged };
}

/** Input of `runAnswer`. */
export type RunAnswerInput = {
  readonly context: KeeperContext;
  readonly from: 'agent' | 'keeper' | 'lead' | 'person';
  readonly question: string;
};

/** Answers one question. A keeper that answers another keeper has no `ask`, so a question travels one hop. */
export async function runAnswer({ context, from, question }: RunAnswerInput): Promise<Answer | AgentFailure> {
  const writer = Option.none<readonly string[]>();
  const tools = buildTools({ canAsk: from !== 'keeper', context, isCase: false, writer });

  const message = [
    `A question from the ${from}:`,
    question,
    '\nLook it up or run a command before you answer. Give a verdict only for a yes-or-no question.',
    'Name the clauses the answer rests on and cite evidence as path, line and the text there.',
  ].join('\n');

  const outcome = await runKeeperJob({ context, job: 'answer', maxRequests: ANSWER_MAX_REQUESTS, message, submit: ANSWER_SUBMIT, tools });

  if ('failed' in outcome) {
    return outcome.failed;
  }

  const decoded = decodeSubmission(outcome.submitted);
  const submission = Option.getOrThrow(decoded);

  return readAnswer({ submission });
}
