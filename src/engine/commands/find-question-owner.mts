/** Finding the contract that owns a given open question id. */
import { Effect, Option, Result } from 'effect';
import {
  type Contract,
  type ContractProblem,
  type ProjectInventory,
  type QuestionsFile,
  readQuestions,
} from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import { buildDocumentFailure, buildFailure } from '../failure/index.mts';

const OWNER_CONCURRENCY = 4;

/** Input of `findQuestionOwner`. */
type FindQuestionOwnerInput = Readonly<{ id: string; loaded: ProjectInventory; root: string }>;

type ContractQuestionsOutcome = Readonly<{
  contract: Contract;
  questions: Result.Result<Option.Option<QuestionsFile>, ContractProblem>;
}>;

type SearchOwnersInput = Readonly<{ id: string; outcomes: readonly ContractQuestionsOutcome[] }>;

function findMatchingOwner({ id, outcomes }: SearchOwnersInput): Result.Result<Contract, Failure> {
  for (const { contract, questions } of outcomes) {
    if (Result.isFailure(questions)) {
      const docFailure = buildDocumentFailure({ problem: questions.failure });

      return Result.fail(docFailure);
    }

    if (Option.isSome(questions.success) && questions.success.value.questions.some((open) => open.id === id)) {
      return Result.succeed(contract);
    }
  }

  const quoted = JSON.stringify(id);
  const message = `No open question has the id ${quoted}.`;

  const missingFailure = buildFailure({
    code: 'unknown_question',
    help: 'Run `tenet review` to list the open questions.',
    message,
  });

  return Result.fail(missingFailure);
}

/** Finds the contract that owns open question `id`, failing with `unknown_question` if absent. */
export async function findQuestionOwner({
  id,
  loaded,
  root,
}: FindQuestionOwnerInput): Promise<Result.Result<Contract, Failure>> {
  const work = Effect.forEach(
    loaded.contracts,
    (contract) =>
      Effect.promise(async (): Promise<ContractQuestionsOutcome> => ({
        contract,
        questions: await readQuestions({ directory: contract.dir, root }),
      })),
    { concurrency: OWNER_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);

  return findMatchingOwner({ id, outcomes });
}
