/** The dollar budget of the fake models, which the fake jobs' costs spend. No model is called. */
import type { Models } from '../../../jobs/index.mts';

/**
 * Input of `buildFakeBudget`. `budgetUsd` is the run's budget, with no limit when left out. The budget counts as spent
 * with `isSpent`, once `readChecks` counts `spentAfterChecks` keeper `check` jobs, or once the costs reach `budgetUsd`.
 */
type BuildFakeBudgetInput = {
  readonly budgetUsd?: number;
  readonly isSpent?: boolean;
  readonly readChecks: () => number;
  readonly spentAfterChecks?: number;
};

/** The fake budget, and what adds one fake job's cost to what it spent. */
type FakeBudget = { readonly addCost: (costUsd: number) => void; readonly budget: Models['budget'] };

/** What the fake jobs spent so far. */
class Ledger {
  readonly #state = { spentUsd: 0 };

  /** Adds the cost of one fake job. */
  addCost(costUsd: number): void {
    this.#state.spentUsd += costUsd;
  }

  /** The costs added so far. */
  readSpentUsd(): number {
    return this.#state.spentUsd;
  }
}

/** Builds the fake budget. What is left of a spent budget is nothing. */
export function buildFakeBudget(input: BuildFakeBudgetInput): FakeBudget {
  const { budgetUsd = Number.POSITIVE_INFINITY, isSpent = false, readChecks, spentAfterChecks = Number.POSITIVE_INFINITY } = input;
  const ledger = new Ledger();

  function addCost(costUsd: number): void {
    ledger.addCost(costUsd);
  }

  function isBudgetSpent(): boolean {
    return isSpent || readChecks() >= spentAfterChecks || ledger.readSpentUsd() >= budgetUsd;
  }

  function readLeftUsd(): number {
    if (isBudgetSpent()) {
      return 0;
    }

    return budgetUsd - ledger.readSpentUsd();
  }

  function readSpentUsd(): number {
    return ledger.readSpentUsd();
  }

  return { addCost, budget: { isSpent: isBudgetSpent, readLeftUsd, readSpentUsd } };
}
