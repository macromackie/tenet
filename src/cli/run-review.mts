/** Runs `tenet review`: answer one question, walk interactively on a terminal, or list questions. */
import { Effect, Option, Result } from 'effect';
import type { Report } from '../report/index.mts';
import { buildTerminal } from './emit/index.mts';
import type { Environment } from './environment/index.mts';
import { buildFailure } from './failure/index.mts';
import { createLiveLine } from './live.mts';
import type { EngineOperations } from './operations.mts';
import type { CliStreams } from './output.mts';
import { type Invocation, readInvocationValue } from './parser/index.mts';
import { walkReview } from './review.mts';

/** Input of `runReviewVerb`. */
type RunReviewVerbInput = Readonly<{
  environment: Environment;
  invocation: Invocation;
  operations: EngineOperations;
  signal: AbortSignal;
  streams: CliStreams;
}>;

/** Outcome of running `tenet review`. */
type ReviewVerbOutcome = Readonly<{
  isInterrupted: boolean;
  report: Report;
}>;

type AnswerOneInput = Readonly<{
  answer: string;
  environment: Environment;
  operations: EngineOperations;
  question: string;
  signal: AbortSignal;
  streams: CliStreams;
}>;

type WalkInteractiveInput = Readonly<{
  environment: Environment;
  only: Option.Option<string>;
  operations: EngineOperations;
  signal: AbortSignal;
  streams: CliStreams;
}>;

type RunReviewWithoutAnswerInput = Readonly<{
  environment: Environment;
  isInteractive: boolean;
  operations: EngineOperations;
  question: Option.Option<string>;
  signal: AbortSignal;
  streams: CliStreams;
}>;

type MissingAnswerInput = Readonly<{ operations: EngineOperations; questionId: string }>;
type FailPromptInput = Readonly<{ error: unknown; operations: EngineOperations }>;
type FormatErrorInput = Readonly<{ error: unknown }>;

function formatPromptError({ error }: FormatErrorInput): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  return JSON.stringify(error);
}

async function answerOneQuestion({
  answer,
  environment,
  operations,
  question,
  signal,
  streams,
}: AnswerOneInput): Promise<ReviewVerbOutcome> {
  const isEnabled = streams.terminals.isStderrTerminal && !environment.screen.isDumbTerminal;
  const live = createLiveLine({ isEnabled, width: streams.terminals.width, writer: streams.error });

  try {
    const report = await operations.answer({ key: answer, question, signal, sink: live.sink });

    return { isInterrupted: signal.aborted, report };
  } finally {
    live.clear();
  }
}

async function failPrompt({ error, operations }: FailPromptInput): Promise<ReviewVerbOutcome> {
  const listed = await operations.listQuestions();
  const detail = formatPromptError({ error });
  const message = `Tenet could not prompt on the terminal: ${detail}`;

  const failure = buildFailure({
    code: 'prompt',
    help: 'Answer one question with tenet review <question> <key>.',
    message,
  });

  return { isInterrupted: false, report: { ...listed, failure } };
}

async function walkInteractiveReview({
  environment,
  only,
  operations,
  signal,
  streams,
}: WalkInteractiveInput): Promise<ReviewVerbOutcome> {
  const terminal = buildTerminal({
    environment,
    isTerminal: streams.terminals.isStderrTerminal,
    width: streams.terminals.width,
  });

  const attempt = Effect.tryPromise(
    async () => await walkReview({ only, operations, signal, walk: { keys: streams.keys, prompt: streams.error, terminal } }),
  );

  const wrapped = Effect.result(attempt);
  const settled = await Effect.runPromise(wrapped);

  if (Result.isSuccess(settled)) {
    return { isInterrupted: settled.success.isInterrupted || signal.aborted, report: settled.success.report };
  }

  return await failPrompt({ error: settled.failure, operations });
}

async function failMissingAnswer({ operations, questionId }: MissingAnswerInput): Promise<ReviewVerbOutcome> {
  const listed = await operations.listQuestions();
  const message = `No answer was given for question ${questionId}.`;

  const failure = buildFailure({
    code: 'no_answer',
    help: 'Answer it with tenet review <question> <key>, or run tenet review on a terminal.',
    message,
  });

  return { isInterrupted: false, report: { ...listed, failure } };
}

async function runReviewWithoutAnswer({
  environment,
  isInteractive,
  operations,
  question,
  signal,
  streams,
}: RunReviewWithoutAnswerInput): Promise<ReviewVerbOutcome> {
  if (isInteractive) {
    return await walkInteractiveReview({ environment, only: question, operations, signal, streams });
  }

  if (Option.isSome(question)) {
    return await failMissingAnswer({ operations, questionId: question.value });
  }

  return { isInterrupted: false, report: await operations.listQuestions() };
}

/** Runs `tenet review`: answer one question, walk interactively on a terminal, or list questions. */
export async function runReviewVerb({
  environment,
  invocation,
  operations,
  signal,
  streams,
}: RunReviewVerbInput): Promise<ReviewVerbOutcome> {
  const { terminals } = streams;
  const isInteractive = terminals.isStdinTerminal && terminals.isStderrTerminal && !invocation.flags.useJson;
  const question = readInvocationValue({ invocation, name: 'question' });
  const answer = readInvocationValue({ invocation, name: 'answer' });

  if (Option.isSome(question) && Option.isSome(answer)) {
    return await answerOneQuestion({ answer: answer.value, environment, operations, question: question.value, signal, streams });
  }

  if (Option.isNone(answer)) {
    return await runReviewWithoutAnswer({ environment, isInteractive, operations, question, signal, streams });
  }

  return { isInterrupted: false, report: await operations.listQuestions() };
}
