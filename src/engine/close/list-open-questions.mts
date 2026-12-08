/** Listing every open question across a set of contracts in contract order. */
import { Effect, Option, Result } from 'effect';
import { type Contract, type ContractProblem, readQuestions } from '../../contracts/index.mts';
import type { QuestionReport } from '../../report/index.mts';

const QUESTIONS_CONCURRENCY = 8;

/** Input of `listOpenQuestions`. */
type ListOpenQuestionsInput = Readonly<{
  contracts: readonly Contract[];
  root: string;
}>;

type ReadContractQuestionsInput = Readonly<{ contract: Contract; root: string }>;

async function readContractQuestions({
  contract,
  root,
}: ReadContractQuestionsInput): Promise<Result.Result<readonly QuestionReport[], ContractProblem>> {
  const found = await readQuestions({ directory: contract.dir, root });

  if (Result.isFailure(found)) {
    return Result.fail(found.failure);
  }

  if (Option.isNone(found.success)) {
    return Result.succeed([]);
  }

  const reports = found.success.value.questions.map((question): QuestionReport => ({
    ...question,
    contract: contract.name,
  }));

  return Result.succeed(reports);
}

/** Lists every open question across `contracts` in contract order. */
export async function listOpenQuestions({
  contracts,
  root,
}: ListOpenQuestionsInput): Promise<Result.Result<readonly QuestionReport[], ContractProblem>> {
  const work = Effect.forEach(
    contracts,
    (contract) => Effect.promise(async () => await readContractQuestions({ contract, root })),
    { concurrency: QUESTIONS_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);
  const open: QuestionReport[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    open.push(...outcome.success);
  }

  return Result.succeed(open);
}
