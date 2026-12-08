/** Answering an open question in `assets/questions.json`, applying its effect to `CONTRACT.md` and `assets/notes.md`. */
import { Option, Result } from 'effect';
import {
  attachHelp,
  type ContractProblem,
  createProblem,
  type Question,
} from '../../vocabulary/index.mts';
import { ASSETS_DIRECTORY, NOTES_FILE, QUESTIONS_FILE } from '../constants.mts';
import { appendNoteAnswer, formatAnswerItem, readNotes } from '../notes/index.mts';
import type { Answered, Answerer, QuestionsFile } from '../types.mts';
import { planAnswerDocument, type PlannedAnswer } from './plan-answer.mts';
import { readQuestions } from './read-questions.mts';
import { writeAnswerFiles } from './write-answer-files.mts';

/** Input of `answerQuestion`. */
type AnswerQuestionInput = Readonly<{
  answerer: Answerer;
  directory: string;
  id: string;
  key: string;
  root: string;
}>;

type QuestionOptionItem = Question['options'][number];
type FindOptionInput = Readonly<{ key: string; path: string; question: Question }>;
type OptionOnlyInput = Readonly<{ option: QuestionOptionItem }>;
type LookupQuestionInput = Readonly<{ directory: string; id: string; root: string }>;
type LocatedQuestion = Readonly<{ question: Question; remaining: QuestionsFile }>;
type ExtractQuestionInput = Readonly<{ id: string; path: string; stored: QuestionsFile }>;

type PlanNotesInput = Readonly<{
  answerer: Answerer;
  directory: string;
  option: QuestionOptionItem;
  question: Question;
  root: string;
}>;

type ApplyLocatedInput = Readonly<{
  answerer: Answerer;
  directory: string;
  key: string;
  located: LocatedQuestion;
  root: string;
}>;

type CommitAnswerInput = Readonly<{
  answerer: Answerer;
  directory: string;
  located: LocatedQuestion;
  option: QuestionOptionItem;
  planned: PlannedAnswer;
  root: string;
}>;

function findOption({ key, path, question }: FindOptionInput): Result.Result<QuestionOptionItem, ContractProblem> {
  const found = question.options.find((option) => option.key === key);

  if (found !== undefined) {
    return Result.succeed(found);
  }

  const keys = question.options.map((option) => option.key).join(', ');
  const quotedId = JSON.stringify(question.id);
  const quotedKey = JSON.stringify(key);
  const base = createProblem({ message: `the question ${quotedId} has no option ${quotedKey}`, path });
  const helped = attachHelp({ help: `Answer with one of: ${keys}.`, problem: base });

  return Result.fail(helped);
}

function formatOptionAnswer({ option }: OptionOnlyInput): string {
  if (option.effect.do === 'note') {
    return `${option.label} Note: ${option.effect.text}`;
  }

  return option.label;
}

function extractQuestion({ id, path, stored }: ExtractQuestionInput): Result.Result<LocatedQuestion, ContractProblem> {
  const found = stored.questions.find((open) => open.id === id);

  if (found === undefined) {
    const quoted = JSON.stringify(id);
    const problem = createProblem({ message: `no open question has the id ${quoted}`, path });

    return Result.fail(problem);
  }

  const kept = stored.questions.filter((open) => open.id !== id);
  const remaining: QuestionsFile = { questions: kept, schema: 'tenet.questions/1' };

  return Result.succeed({ question: found, remaining });
}

async function findOpenQuestion({
  directory,
  id,
  root,
}: LookupQuestionInput): Promise<Result.Result<LocatedQuestion, ContractProblem>> {
  const questionsPath = `${directory}/${ASSETS_DIRECTORY}/${QUESTIONS_FILE}`;
  const stored = await readQuestions({ directory, root });

  if (Result.isFailure(stored)) {
    return Result.fail(stored.failure);
  }

  if (Option.isNone(stored.success)) {
    const problem = createProblem({ message: 'the contract has no open questions', path: questionsPath });

    return Result.fail(problem);
  }

  return extractQuestion({ id, path: questionsPath, stored: stored.success.value });
}

async function planUpdatedNotes({
  answerer,
  directory,
  option,
  question,
  root,
}: PlanNotesInput): Promise<Result.Result<string, ContractProblem>> {
  const currentNotes = await readNotes({ directory, root });

  if (Result.isFailure(currentNotes)) {
    return Result.fail(currentNotes.failure);
  }

  const answerText = formatOptionAnswer({ option });
  const item = formatAnswerItem({ answer: answerText, date: answerer.on, question: question.text, who: answerer.by });
  const notesPath = `${directory}/${ASSETS_DIRECTORY}/${NOTES_FILE}`;

  return appendNoteAnswer({ item, notes: currentNotes.success, path: notesPath });
}

async function commitPlannedAnswer({
  answerer,
  directory,
  located,
  option,
  planned,
  root,
}: CommitAnswerInput): Promise<Result.Result<Answered, ContractProblem>> {
  const nextNotes = await planUpdatedNotes({ answerer, directory, option, question: located.question, root });

  if (Result.isFailure(nextNotes)) {
    return Result.fail(nextNotes.failure);
  }

  const saved = await writeAnswerFiles({
    directory,
    document: planned.document,
    notes: nextNotes.success,
    remaining: located.remaining,
    root,
  });

  return Result.map(saved, (): Answered => ({ clause: planned.clause, document: planned.document }));
}

async function applyLocatedAnswer({
  answerer,
  directory,
  key,
  located,
  root,
}: ApplyLocatedInput): Promise<Result.Result<Answered, ContractProblem>> {
  const questionsPath = `${directory}/${ASSETS_DIRECTORY}/${QUESTIONS_FILE}`;
  const option = findOption({ key, path: questionsPath, question: located.question });

  if (Result.isFailure(option)) {
    return Result.fail(option.failure);
  }

  const planned = await planAnswerDocument({
    answerer,
    directory,
    effect: option.success.effect,
    question: located.question,
    root,
  });

  if (Result.isFailure(planned)) {
    return Result.fail(planned.failure);
  }

  return await commitPlannedAnswer({ answerer, directory, located, option: option.success, planned: planned.success, root });
}

/**
 * Answers open question `id` with option `key`: validates and computes every edit first (`CONTRACT.md`, `notes.md`,
 * `questions.json`), writing nothing unless every change is valid.
 */
export async function answerQuestion({
  answerer,
  directory,
  id,
  key,
  root,
}: AnswerQuestionInput): Promise<Result.Result<Answered, ContractProblem>> {
  const located = await findOpenQuestion({ directory, id, root });

  if (Result.isFailure(located)) {
    return Result.fail(located.failure);
  }

  return await applyLocatedAnswer({ answerer, directory, key, located: located.success, root });
}
