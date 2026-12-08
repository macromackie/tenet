/** Unit tests for the interactive `tenet review` prompt loop. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { INTERRUPT_KEY, walkReview } from 'tenet/cli';
import type { Report, Terminal } from 'tenet/report';
import {
  assertTextMatch,
  buildFailedReport,
  buildQuestionsReport,
  createDouble,
  createTypedKeys,
} from './support/index.mts';

const PROMPT_TERMINAL = {
  isColorAllowed: false,
  isTerminal: true,
  isUtf8: true,
  width: 80,
} as const satisfies Terminal;

type WalkWithInput = Readonly<{
  keys: string;
  listed: Report;
  only: Option.Option<string>;
}>;

type WalkedResult = Readonly<{
  calls: readonly string[];
  isInterrupted: boolean;
  prompted: string;
  report: Report;
}>;

async function walkWith({ keys, listed, only }: WalkWithInput): Promise<WalkedResult> {
  const reports = new Map<string, Report>([['questions', listed]]);
  const double = createDouble({ reports });

  const operations = await double.open({
    environment: { hasModelKey: false, isAttended: true, models: {}, today: '2026-11-30' },
    isPrivate: false,
    start: '/nowhere',
  });

  const promptChunks: string[] = [];

  function writePrompt(text: string): void {
    promptChunks.push(text);
  }

  const controller = new AbortController();
  const typed = createTypedKeys({ keys });

  const outcome = await walkReview({
    only,
    operations,
    signal: controller.signal,
    walk: { keys: typed, prompt: { write: writePrompt }, terminal: PROMPT_TERMINAL },
  });

  return {
    calls: double.readLog().calls,
    isInterrupted: outcome.isInterrupted,
    prompted: promptChunks.join(''),
    report: outcome.report,
  };
}

async function checkEachQuestionAndSkip(): Promise<void> {
  const listed = buildQuestionsReport({ ids: ['q-1', 'q-2', 'q-3'] });
  const none = Option.none<string>();
  const walked = await walkWith({ keys: 'y\ns\nn\n', listed, only: none });
  const whats = walked.report.changes.map((change) => change.what);

  assert.deepEqual(walked.calls, ['questions', 'answer q-1 y', 'answer q-3 n']);
  assert.equal(walked.isInterrupted, false);
  assert.deepEqual(whats, ['answered q-1 with y', 'answered q-3 with n']);
  assertTextMatch({ expected: true, haystack: walked.prompted, needle: '1 of 3   q-1   y, n, s: y' });
  assertTextMatch({ expected: true, haystack: walked.prompted, needle: '3 of 3   q-3   y, n, s: n' });
  assertTextMatch({ expected: true, haystack: walked.prompted, needle: 'Question q-2.' });
}

async function checkInvalidKeyRePrompts(): Promise<void> {
  const listed = buildQuestionsReport({ ids: ['q-1'] });
  const none = Option.none<string>();
  const walked = await walkWith({ keys: 'xy', listed, only: none });

  assert.deepEqual(walked.calls, ['questions', 'answer q-1 y']);
  assertTextMatch({ expected: true, haystack: walked.prompted, needle: 'Press one of y, n, s.' });
}

async function checkEndOfInputLeavesRestOpen(): Promise<void> {
  const two = buildQuestionsReport({ ids: ['q-1', 'q-2'] });
  const one = buildQuestionsReport({ ids: ['q-1'] });
  const none = Option.none<string>();
  const walked = await walkWith({ keys: 'y', listed: two, only: none });
  const unanswered = await walkWith({ keys: '', listed: one, only: none });

  assert.deepEqual(walked.calls, ['questions', 'answer q-1 y']);
  assert.equal(unanswered.report.questions.length, 1);
}

async function checkInterruptKeepsAnswers(): Promise<void> {
  const listed = buildQuestionsReport({ ids: ['q-1', 'q-2'] });
  const none = Option.none<string>();
  const walked = await walkWith({ keys: `y${INTERRUPT_KEY}`, listed, only: none });

  assert.equal(walked.isInterrupted, true);
  assert.deepEqual(walked.calls, ['questions', 'answer q-1 y']);
  assert.equal(walked.report.changes.length, 1);
}

async function checkSingleQuestionIdFilter(): Promise<void> {
  const listed = buildQuestionsReport({ ids: ['q-1', 'q-2'] });
  const only = Option.some('q-2');
  const walked = await walkWith({ keys: 'n', listed, only });

  assert.deepEqual(walked.calls, ['questions', 'answer q-2 n']);
  assertTextMatch({ expected: false, haystack: walked.prompted, needle: 'Question q-1.' });
}

async function checkFailedListSkipsPrompt(): Promise<void> {
  const listed = buildFailedReport({ code: 'document', command: 'review' });
  const none = Option.none<string>();
  const walked = await walkWith({ keys: 'y', listed, only: none });

  assert.equal(walked.report.failure !== undefined, true);
  assert.equal(walked.prompted, '');
}

void describe('cli interactive review walk', () => {
  void it('takes one key per question and stores nothing on skip', async () => {
    await checkEachQuestionAndSkip();
  });

  void it('asks again when an unoffered key is pressed', async () => {
    await checkInvalidKeyRePrompts();
  });

  void it('leaves remaining questions open on end of input', async () => {
    await checkEndOfInputLeavesRestOpen();
  });

  void it('stops on Ctrl-C and keeps answered questions', async () => {
    await checkInterruptKeepsAnswers();
  });

  void it('walks only the requested question id when given', async () => {
    await checkSingleQuestionIdFilter();
  });

  void it('returns a failed question list without prompting', async () => {
    await checkFailedListSkipsPrompt();
  });
});
