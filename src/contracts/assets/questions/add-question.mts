/** Adding an open question to `assets/questions.json` with id deduplication. */
import { Option, Result } from 'effect';
import { type ContractProblem, deriveQuestionId, type Question } from '../../vocabulary/index.mts';
import type { FileChange, QuestionsFile } from '../types.mts';
import { readQuestions } from './read-questions.mts';
import { writeQuestions } from './write-questions.mts';

/** Input of `addQuestion`. */
type AddQuestionInput = Readonly<{
  directory: string;
  question: Question;
  root: string;
}>;

function createEmptyQuestions(): QuestionsFile {
  return { questions: [], schema: 'tenet.questions/1' };
}

type AppendQuestionInput = Readonly<{
  directory: string;
  question: Question;
  root: string;
  stored: QuestionsFile;
}>;

async function appendIfNew({
  directory,
  question,
  root,
  stored,
}: AppendQuestionInput): Promise<Result.Result<FileChange, ContractProblem>> {
  const id = deriveQuestionId({ clause: question.clause ?? '', kind: question.kind, text: question.text });

  if (stored.questions.some((open) => open.id === id)) {
    return Result.succeed('unchanged');
  }

  const updated: QuestionsFile = { questions: [...stored.questions, { ...question, id }], schema: 'tenet.questions/1' };
  const written = await writeQuestions({ directory, questions: updated, root });

  return Result.map(written, (): FileChange => 'changed');
}

/**
 * Stores `question` in `assets/questions.json` unless an open question with the same derived id already exists.
 * Recomputes `id` from `kind`, `clause`, and `text`. Returns `'changed'` or `'unchanged'`.
 */
export async function addQuestion({
  directory,
  question,
  root,
}: AddQuestionInput): Promise<Result.Result<FileChange, ContractProblem>> {
  const existing = await readQuestions({ directory, root });

  if (Result.isFailure(existing)) {
    return Result.fail(existing.failure);
  }

  const stored = Option.getOrElse(existing.success, () => createEmptyQuestions());

  return await appendIfNew({ directory, question, root, stored });
}
