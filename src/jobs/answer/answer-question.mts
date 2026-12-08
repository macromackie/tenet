/** The answer pipeline of `ask`: one question to one keeper, and its answer as one event. */
import { Option } from 'effect';
import type { Contract, JobError, Request } from '../../protocol/index.mts';
import { type Ports, readFailureError, readReadyKeeper } from '../ports/index.mts';

/** What the keeper is asked when the payload's question is null: the state of its contract. */
const STATE_QUESTION = 'Explain the state of your contract: which clauses hold, which are violated or unverified, and why.';

/** The error of an ask once the budget is spent. */
const BUDGET_SPENT = { code: 'budget', message: 'the budget is spent, so no keeper may be asked' } as const satisfies JobError;

/** Input of `readUnready`. */
type ReadUnreadyInput = { readonly ports: Ports };

/** Why no keeper may answer: `no_model` without models, `budget` once the budget is spent. */
function readUnready({ ports }: ReadUnreadyInput): Option.Option<JobError> {
  const isSpent = Option.exists(ports.models, (models) => models.budget.isSpent());

  if (isSpent) {
    return Option.some(BUDGET_SPENT);
  }

  return Option.some(NO_MODEL);
}

/** The error of an ask with no model to answer it. */
const NO_MODEL = { code: 'no_model', message: 'answering a question needs a model key' } as const satisfies JobError;

/** Input of `answerQuestion`. */
type AnswerQuestionInput = { readonly contract: Contract; readonly ports: Ports; readonly request: Request<'ask'> };

/**
 * Asks the contract's keeper and emits its answer as one `answer` event. A null question asks the keeper to explain
 * the state of its contract. Without a model the job ends with `no_model`, and once the budget is spent with `budget`.
 */
export async function answerQuestion({ contract, ports, request }: AnswerQuestionInput): Promise<Option.Option<JobError>> {
  const keeper = readReadyKeeper({ name: contract.name, ports });

  if (Option.isNone(keeper)) {
    return readUnready({ ports });
  }

  ports.emit({ contract: contract.name, event: 'progress', text: 'asking the keeper' });

  const answer = await keeper.value.answer({ from: request.payload.from, question: request.payload.question ?? STATE_QUESTION });

  if ('kind' in answer) {
    const error = readFailureError({ failure: answer });

    return Option.some(error);
  }

  ports.emit({ ...answer, contract: contract.name, event: 'answer' });

  return Option.none();
}
