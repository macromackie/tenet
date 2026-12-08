/** Answering one open question on disk and reporting the resulting file `Change` entries. */
import { join } from 'node:path';
import { Option, Result } from 'effect';
import { answerQuestion, CONTRACT_FILE, NOTES_FILE, QUESTIONS_FILE, readQuestions } from '../../contracts/index.mts';
import type { Action, Change, Failure } from '../../report/index.mts';
import { hasDiskFile } from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';

/** Result of writing an answer to disk: the optional rewritten clause ID and report file changes. */
type AppliedAnswer = Readonly<{
  changes: readonly Change[];
  clause: Option.Option<string>;
}>;

/** Input of `applyAnswerToDisk`. */
type ApplyAnswerToDiskInput = Readonly<{
  by: string;
  directory: string;
  id: string;
  key: string;
  on: string;
  root: string;
}>;

type ActionFlagInput = Readonly<{ isExisting: boolean }>;
type DocChangeInput = Readonly<{ directory: string; wasRewritten: boolean }>;

type BuildAnswerChangesInput = Readonly<{
  directory: string;
  hadNotesBefore: boolean;
  root: string;
  wasRewritten: boolean;
}>;

function pickNotesAction({ isExisting }: ActionFlagInput): Action {
  if (isExisting) {
    return 'updated';
  }

  return 'created';
}

function pickQuestionsAction({ isExisting }: ActionFlagInput): Action {
  if (isExisting) {
    return 'updated';
  }

  return 'removed';
}

function buildDocChanges({ directory, wasRewritten }: DocChangeInput): readonly Change[] {
  if (wasRewritten) {
    return [{ action: 'updated', path: `${directory}/${CONTRACT_FILE}`, what: 'answered a question' }];
  }

  return [];
}

async function buildChanges({
  directory,
  hadNotesBefore,
  root,
  wasRewritten,
}: BuildAnswerChangesInput): Promise<Result.Result<readonly Change[], Failure>> {
  const remaining = await readQuestions({ directory, root });

  if (Result.isFailure(remaining)) {
    const docFailure = buildDocumentFailure({ problem: remaining.failure });

    return Result.fail(docFailure);
  }

  const docChanges = buildDocChanges({ directory, wasRewritten });
  const notesAction = pickNotesAction({ isExisting: hadNotesBefore });
  const hasRemaining = Option.isSome(remaining.success);
  const questionsAction = pickQuestionsAction({ isExisting: hasRemaining });

  return Result.succeed([
    ...docChanges,
    { action: notesAction, path: `${directory}/assets/${NOTES_FILE}`, what: 'recorded the answer' },
    { action: questionsAction, path: `${directory}/assets/${QUESTIONS_FILE}`, what: 'removed the answered question' },
  ]);
}

/** Writes the answer for `id` in `directory` and returns the modified clause ID and report changes. */
export async function applyAnswerToDisk({
  by,
  directory,
  id,
  key,
  on,
  root,
}: ApplyAnswerToDiskInput): Promise<Result.Result<AppliedAnswer, Failure>> {
  const notesDisk = join(root, `${directory}/assets/${NOTES_FILE}`);
  const hadNotesBefore = await hasDiskFile({ path: notesDisk });
  const answeredResult = await answerQuestion({ answerer: { by, on }, directory, id, key, root });

  if (Result.isFailure(answeredResult)) {
    const docFailure = buildDocumentFailure({ problem: answeredResult.failure });

    return Result.fail(docFailure);
  }

  const wasRewritten = Option.isSome(answeredResult.success.document);
  const changesResult = await buildChanges({ directory, hadNotesBefore, root, wasRewritten });

  return Result.map(changesResult, (changes) => ({ changes, clause: answeredResult.success.clause }));
}
