/** Planning the `CONTRACT.md` edit for an answered open question. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from '../../../cases/index.mts';
import {
  applyContractChange,
  CONTRACT_FILE,
  parseContractDocument,
} from '../../document/index.mts';
import {
  buildIoProblem,
  type ContractChange,
  type ContractProblem,
  createProblem,
  deriveClauseId,
  type Question,
  type QuestionEffect,
  type Source,
} from '../../vocabulary/index.mts';
import type { Answerer } from '../types.mts';

/** Input of `planAnswerDocument`. */
type PlanAnswerDocumentInput = Readonly<{
  answerer: Answerer;
  directory: string;
  effect: QuestionEffect;
  question: Question;
  root: string;
}>;

/** Planned clause id and updated `CONTRACT.md` text for a question answer. */
export type PlannedAnswer = Readonly<{
  clause: Option.Option<string>;
  document: Option.Option<string>;
}>;

type ReadDocumentInput = Readonly<{ path: string; root: string }>;

type StateChangeInput = Readonly<{
  answerer: Answerer;
  path: string;
  question: Question;
  root: string;
  sentence: string;
}>;

type DropChangeInput = Readonly<{
  path: string;
  question: Question;
  root: string;
}>;

type ApplyChangeInput = Readonly<{
  change: ContractChange;
  clauseId: string;
  current: string;
  path: string;
}>;

async function readDocumentText({ path, root }: ReadDocumentInput): Promise<Result.Result<string, ContractProblem>> {
  const disk = join(root, path);

  async function readText(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const settled = await settle({ run: readText });

  if (Result.isFailure(settled)) {
    const problem = buildIoProblem({ error: settled.failure, path });

    return Result.fail(problem);
  }

  return Result.succeed(settled.success);
}

type BuildStateChangeInput = Readonly<{
  clauseIds: readonly string[];
  questionClause: Option.Option<string>;
  sentence: string;
  source: Source;
}>;

function buildStateChange({ clauseIds, questionClause, sentence, source }: BuildStateChangeInput): ContractChange {
  if (Option.isSome(questionClause) && clauseIds.includes(questionClause.value)) {
    return { replace_clause: { id: questionClause.value, sentence, source } };
  }

  return { add_clause: { sentence, source } };
}

function applyPlannedChange({
  change,
  clauseId,
  current,
  path,
}: ApplyChangeInput): Result.Result<PlannedAnswer, ContractProblem> {
  const currentOption = Option.some(current);
  const edited = applyContractChange({ change, path, text: currentOption });

  if (Result.isFailure(edited)) {
    return Result.fail(edited.failure);
  }

  const clause = Option.some(clauseId);
  const document = Option.some(edited.success);

  return Result.succeed({ clause, document });
}

type PlanStateWithCurrentInput = Readonly<{
  answerer: Answerer;
  current: string;
  path: string;
  question: Question;
  sentence: string;
}>;

function planStateWithCurrent({
  answerer,
  current,
  path,
  question,
  sentence,
}: PlanStateWithCurrentInput): Result.Result<PlannedAnswer, ContractProblem> {
  const parsed = parseContractDocument({ path, text: current });

  if (Result.isFailure(parsed)) {
    return Result.fail(parsed.failure);
  }

  const source: Source = { by: answerer.by, on: answerer.on, type: 'stated' };
  const clauseIds = parsed.success.clauses.map((clause) => clause.id);
  const questionClause = Option.fromUndefinedOr(question.clause);
  const change = buildStateChange({ clauseIds, questionClause, sentence, source });
  const clauseId = deriveClauseId({ sentence });

  return applyPlannedChange({ change, clauseId, current, path });
}

async function planStateEffect({
  answerer,
  path,
  question,
  root,
  sentence,
}: StateChangeInput): Promise<Result.Result<PlannedAnswer, ContractProblem>> {
  const current = await readDocumentText({ path, root });

  if (Result.isFailure(current)) {
    return Result.fail(current.failure);
  }

  return planStateWithCurrent({ answerer, current: current.success, path, question, sentence });
}

async function planDropEffect({
  path,
  question,
  root,
}: DropChangeInput): Promise<Result.Result<PlannedAnswer, ContractProblem>> {
  if (question.clause === undefined) {
    const quoted = JSON.stringify(question.id);
    const problem = createProblem({ message: `the question ${quoted} names no clause to drop`, path });

    return Result.fail(problem);
  }

  const current = await readDocumentText({ path, root });

  if (Result.isFailure(current)) {
    return Result.fail(current.failure);
  }

  const change: ContractChange = { drop_clause: { id: question.clause } };

  return applyPlannedChange({ change, clauseId: question.clause, current: current.success, path });
}

/** Computes and validates the `CONTRACT.md` edit (if any) required by `effect` without writing to disk. */
export async function planAnswerDocument({
  answerer,
  directory,
  effect,
  question,
  root,
}: PlanAnswerDocumentInput): Promise<Result.Result<PlannedAnswer, ContractProblem>> {
  const path = `${directory}/${CONTRACT_FILE}`;

  switch (effect.do) {
    case 'fix':
    case 'note': {
      const none = Option.none<string>();

      return Result.succeed({ clause: none, document: none });
    }
    case 'drop': {
      return await planDropEffect({ path, question, root });
    }
    case 'state': {
      return await planStateEffect({ answerer, path, question, root, sentence: effect.sentence });
    }
  }
}
