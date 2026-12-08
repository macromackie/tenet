/** Whether a reading may start, and why not. */
import { Option, Result } from 'effect';
import type { Keeper, Reason } from '../../protocol/index.mts';
import type { Models } from '../ports/index.mts';
import type { ContractWork } from './types.mts';

/** The models and the keeper of one contract, ready for a reading. */
export type Reader = { readonly keeper: Keeper; readonly models: Models };

/** Input of `readReader`. */
type ReadReaderInput = { readonly work: ContractWork };

/**
 * The reader of a contract, or why no reading may start: `no_model` without models, `budget` once the budget is
 * spent, and `keeper_error` when the contract has no keeper.
 */
export function readReader({ work }: ReadReaderInput): Result.Result<Reader, Reason> {
  const { models } = work.ports;

  if (Option.isNone(models)) {
    return Result.fail('no_model');
  }

  if (models.value.budget.isSpent()) {
    return Result.fail('budget');
  }

  const found = models.value.keepers.get(work.contract.name);
  const keeper = Option.fromUndefinedOr(found);

  if (Option.isNone(keeper)) {
    return Result.fail('keeper_error');
  }

  return Result.succeed({ keeper: keeper.value, models: models.value });
}
