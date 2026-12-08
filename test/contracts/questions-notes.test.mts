/** Tests for `questions.json` and `notes.md` reading, answering, appending, and validation. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result } from 'effect';
import {
  addQuestion,
  answerQuestion,
  appendNoteAnswer,
  checkNotes,
  CONTRACT_FILE,
  formatAnswerItem,
  NOTES_BYTES,
  type Question,
  readNotes,
  readQuestions,
  writeNotes,
} from 'tenet/contracts';
import { makeProject } from '../sandbox/index.mts';
import { readCoreFixture } from './support/index.mts';

const DIR = '.contracts/refunds';

const SAMPLE_QUESTION: Question = {
  asked_by: 'keeper',
  clause: 'an-empty-batch-returns-an-empty-result',
  id: 'q-11111111',
  kind: 'unclear_bug',
  options: [
    { effect: { do: 'drop' }, key: 'd', label: 'drop clause' },
    { effect: { do: 'note', text: 'Keep empty behavior documented.' }, key: 'n', label: 'add note' },
  ],
  text: 'Should empty batches remain a clause?',
};

function readPresent<Value>(result: Result.Result<Option.Option<Value>, unknown>): Value {
  const option = Result.getOrThrow(result);

  return Option.getOrThrow(option);
}

async function createQuestionsFixtureProject(context: TestContext): Promise<string> {
  const docText = await readCoreFixture({ relativePath: 'test/fixtures/documents/refunds/CONTRACT.md' });
  const questionsText = await readCoreFixture({ relativePath: 'test/fixtures/examples/questions.json' });

  return await makeProject({
    context,
    files: {
      [`${DIR}/${CONTRACT_FILE}`]: docText,
      [`${DIR}/assets/questions.json`]: questionsText,
    },
  });
}

async function checkExampleQuestionsDedup(context: TestContext): Promise<void> {
  const root = await createQuestionsFixtureProject(context);
  const readResult = await readQuestions({ directory: DIR, root });
  const stored = readPresent(readResult);
  const firstQuestion = stored.questions[0];

  assert.ok(firstQuestion !== undefined);

  const addedFirst = await addQuestion({ directory: DIR, question: firstQuestion, root });
  const addedAgain = await addQuestion({ directory: DIR, question: firstQuestion, root });
  const firstChange = Result.getOrThrow(addedFirst);
  const secondChange = Result.getOrThrow(addedAgain);

  assert.deepEqual([stored.questions.length, firstChange, secondChange], [1, 'changed', 'unchanged']);
}

async function checkAnswerStateEffect(context: TestContext): Promise<void> {
  const root = await createQuestionsFixtureProject(context);
  const answerer = { by: '@scott', on: '2026-12-01' };
  const answeredResult = await answerQuestion({ answerer, directory: DIR, id: 'q-3fa9c1d2', key: 'y', root });
  const answered = Result.getOrThrow(answeredResult);
  const docDisk = join(root, DIR, CONTRACT_FILE);
  const updatedDoc = await readFile(docDisk, 'utf-8');
  const notesResult = await readNotes({ directory: DIR, root });
  const updatedNotes = readPresent(notesResult);
  const checks = [Option.isSome(answered.document), updatedDoc.includes('## An empty batch throws EmptyInput.'), updatedNotes.includes('## Answers')];

  assert.deepEqual(checks, [true, true, true]);
}

async function prepareSampleQuestionProject(context: TestContext): Promise<Readonly<{ id: string; root: string }>> {
  const docText = await readCoreFixture({ relativePath: 'test/fixtures/documents/refunds/CONTRACT.md' });
  const root = await makeProject({ context, files: { [`${DIR}/${CONTRACT_FILE}`]: docText } });
  const added = await addQuestion({ directory: DIR, question: SAMPLE_QUESTION, root });
  const readResult = await readQuestions({ directory: DIR, root });
  const stored = readPresent(readResult);
  const id = stored.questions[0]?.id ?? '';
  const change = Result.getOrThrow(added);

  assert.equal(change, 'changed');

  return { id, root };
}

async function checkAnswerDropAndBadKey(context: TestContext): Promise<void> {
  const { id, root } = await prepareSampleQuestionProject(context);
  const answerer = { by: '@scott', on: '2026-12-01' };
  const badKey = await answerQuestion({ answerer, directory: DIR, id, key: 'z', root });
  const droppedResult = await answerQuestion({ answerer, directory: DIR, id, key: 'd', root });
  const dropped = Result.getOrThrow(droppedResult);
  const remainingResult = await readQuestions({ directory: DIR, root });
  const remaining = Result.getOrThrow(remainingResult);
  const isBadFailed = Result.isFailure(badKey);
  const checks = [isBadFailed, Option.isSome(dropped.document), Option.isNone(remaining)];

  assert.deepEqual(checks, [true, true, true]);
}

function checkNotesFormatAndAppend(): void {
  const item = formatAnswerItem({
    answer: 'Yes, throw EmptyInput.',
    date: '2026-12-01',
    question: 'What happens on empty?',
    who: '@scott',
  });

  const empty = Option.none<string>();
  const appendedResult = appendNoteAnswer({ item, notes: empty, path: 'notes.md' });
  const appended = Result.getOrThrow(appendedResult);
  const valid = checkNotes({ path: 'notes.md', text: appended });
  const hasPrefix = appended.startsWith('## Answers\n\n- 2026-12-01, @scott:');
  const isValid = Result.isSuccess(valid);

  assert.deepEqual([hasPrefix, isValid], [true, true]);
}

function checkNotesSizeAndSectionOrder(): void {
  const oversized = 'x'.repeat(NOTES_BYTES + 1);
  const tooBig = checkNotes({ path: 'notes.md', text: oversized });
  const badOrder = checkNotes({ path: 'notes.md', text: '## Answers\n\n- a\n\n## Scope\n\nOut of order.\n' });
  const isTooBigFailed = Result.isFailure(tooBig);
  const isBadOrderFailed = Result.isFailure(badOrder);

  assert.deepEqual([isTooBigFailed, isBadOrderFailed], [true, true]);
}

async function checkNotesReadWrite(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const text = '## Scope\n\nRefunds only.\n';
  const written = await writeNotes({ directory: DIR, root, text });
  const readBack = await readNotes({ directory: DIR, root });
  const readOption = Result.getOrThrow(readBack);
  const stored = Option.getOrNull(readOption);
  const isWritten = Result.isSuccess(written);

  assert.deepEqual([isWritten, stored], [true, text]);
}

void describe('contracts questions and notes', () => {
  void it('reads example questions and deduplicates additions', async (context) =>
    await checkExampleQuestionsDedup(context));
  void it('applies state answers to CONTRACT.md and notes.md', async (context) =>
    await checkAnswerStateEffect(context));
  void it('refuses unknown option keys without mutating and handles drop answers', async (context) =>
    await checkAnswerDropAndBadKey(context));
  void it('formats and appends notes.md answers', () => checkNotesFormatAndAppend());
  void it('validates notes.md size and section order', () => checkNotesSizeAndSectionOrder());
  void it('reads and writes notes.md on disk', async (context) => await checkNotesReadWrite(context));
});
