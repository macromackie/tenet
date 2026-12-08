/** Closing open failure-only questions whose clauses hold again without touching questions raised in this run. */
import { Effect, Option, Result } from 'effect';
import {
  type ContractProblem,
  type Question,
  QUESTIONS_FILE,
  type QuestionsFile,
  readQuestions,
  writeQuestions,
} from '../../contracts/index.mts';
import type { Action, Change, ContractReport } from '../../report/index.mts';
import { countItems } from '../count-items.mts';
import { buildQuestionKey } from '../fold/index.mts';

/** Question kinds that ask only about a clause failure and close once the clause holds again. */
const FAILURE_ONLY_KINDS: ReadonlySet<Question['kind']> = new Set(['behavior_change', 'failing_derived']);

/** Input of `closeSettledQuestions`. */
type CloseSettledQuestionsInput = Readonly<{
  contracts: readonly ContractReport[];
  raisedQuestionKeys: ReadonlySet<string>;
  root: string;
}>;

type CloseOneContractInput = Readonly<{
  contract: ContractReport;
  raisedQuestionKeys: ReadonlySet<string>;
  root: string;
}>;

type RewriteQuestionsInput = Readonly<{
  contract: ContractReport;
  holdingClauses: ReadonlySet<string>;
  raisedQuestionKeys: ReadonlySet<string>;
  root: string;
  stored: QuestionsFile;
}>;

type BuildChangeInput = Readonly<{ closedCount: number; directory: string; keptCount: number }>;

type IsSettledByInput = Readonly<{
  holdingClauses: ReadonlySet<string>;
  question: Question;
}>;

type IsAboutFailureInput = Readonly<{ question: Question }>;
type ActionInput = Readonly<{ keptCount: number }>;

function isQuestionAboutFailure({ question }: IsAboutFailureInput): boolean {
  if (FAILURE_ONLY_KINDS.has(question.kind)) {
    return true;
  }

  return question.kind === 'disagreement' && question.asked_by === 'examiner';
}

function isSettledByHolding({ holdingClauses, question }: IsSettledByInput): boolean {
  return (
    isQuestionAboutFailure({ question }) &&
    question.clause !== undefined &&
    holdingClauses.has(question.clause)
  );
}

function pickCloseAction({ keptCount }: ActionInput): Action {
  if (keptCount === 0) {
    return 'removed';
  }

  return 'updated';
}

function buildClosedChange({ closedCount, directory, keptCount }: BuildChangeInput): Change {
  const action = pickCloseAction({ keptCount });
  const counted = countItems({ noun: 'question', number: closedCount });

  return {
    action,
    path: `${directory}/assets/${QUESTIONS_FILE}`,
    what: `closed ${counted} whose clause holds again`,
  };
}

type SaveKeptQuestionsInput = Readonly<{
  closedCount: number;
  directory: string;
  kept: readonly Question[];
  root: string;
}>;

async function saveKeptQuestions({
  closedCount,
  directory,
  kept,
  root,
}: SaveKeptQuestionsInput): Promise<Result.Result<Option.Option<Change>, ContractProblem>> {
  const written = await writeQuestions({
    directory,
    questions: { questions: kept, schema: 'tenet.questions/1' },
    root,
  });

  if (Result.isFailure(written)) {
    return Result.fail(written.failure);
  }

  const change = buildClosedChange({ closedCount, directory, keptCount: kept.length });
  const some = Option.some(change);

  return Result.succeed(some);
}

async function writeRemainingQuestions({
  contract,
  holdingClauses,
  raisedQuestionKeys,
  root,
  stored,
}: RewriteQuestionsInput): Promise<Result.Result<Option.Option<Change>, ContractProblem>> {
  const kept = stored.questions.filter((question) => {
    const key = buildQuestionKey({ contract: contract.name, id: question.id });

    return raisedQuestionKeys.has(key) || !isSettledByHolding({ holdingClauses, question });
  });

  const closedCount = stored.questions.length - kept.length;

  if (closedCount === 0) {
    const none = Option.none<Change>();

    return Result.succeed(none);
  }

  return await saveKeptQuestions({ closedCount, directory: contract.dir, kept, root });
}

type ReadAndCloseInput = Readonly<{
  contract: ContractReport;
  holdingClauses: ReadonlySet<string>;
  raisedQuestionKeys: ReadonlySet<string>;
  root: string;
}>;

async function readAndCloseContract({
  contract,
  holdingClauses,
  raisedQuestionKeys,
  root,
}: ReadAndCloseInput): Promise<Result.Result<Option.Option<Change>, ContractProblem>> {
  const storedResult = await readQuestions({ directory: contract.dir, root });

  if (Result.isFailure(storedResult)) {
    return Result.fail(storedResult.failure);
  }

  if (Option.isNone(storedResult.success)) {
    const none = Option.none<Change>();

    return Result.succeed(none);
  }

  return await writeRemainingQuestions({
    contract,
    holdingClauses,
    raisedQuestionKeys,
    root,
    stored: storedResult.success.value,
  });
}

async function closeOneContract({
  contract,
  raisedQuestionKeys,
  root,
}: CloseOneContractInput): Promise<Result.Result<Option.Option<Change>, ContractProblem>> {
  const holdingIds = contract.clauses.filter((clause) => clause.state === 'holds').map((clause) => clause.id);
  const holdingClauses = new Set(holdingIds);

  if (holdingClauses.size === 0) {
    const none = Option.none<Change>();

    return Result.succeed(none);
  }

  return await readAndCloseContract({ contract, holdingClauses, raisedQuestionKeys, root });
}

/**
 * Closes open questions whose only subject was a failure of a clause that now holds again, leaving questions raised
 * during this run untouched, and returns the resulting file changes.
 */
export async function closeSettledQuestions({
  contracts,
  raisedQuestionKeys,
  root,
}: CloseSettledQuestionsInput): Promise<Result.Result<readonly Change[], ContractProblem>> {
  const work = Effect.forEach(
    contracts,
    (contract) => Effect.promise(async () => await closeOneContract({ contract, raisedQuestionKeys, root })),
    { concurrency: 1 },
  );

  const outcomes = await Effect.runPromise(work);
  const changes: Change[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    const items = Option.toArray(outcome.success);

    changes.push(...items);
  }

  return Result.succeed(changes);
}
