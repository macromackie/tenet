/** The one dollar budget that every agent of a run shares. */
import { Effect, Schedule } from 'effect';
import type { AgentCost } from '../types.mts';

/** How long a request waits before it asks for room again. */
const ADMIT_POLL_MS = 50;

/** Input of the `Budget` constructor. */
type BudgetInput = { readonly limitUsd: number; readonly onCost: (cost: AgentCost) => void };

/** Whether a request may start. */
type Admission = 'admitted' | 'refused';

type Attempt = Admission | 'waiting';

/** Whether an attempt has an answer, so admission stops polling. */
function isDecided(outcome: Attempt): boolean {
  return outcome !== 'waiting';
}

/** Input of `Budget.settle`. */
type SettleInput = AgentCost;

/**
 * Admits model requests while money remains. A request reserves the largest turn cost seen so far, and a request
 * waits while the running requests' reserves leave no room, so parallel jobs do not overshoot the limit.
 */
export class Budget {
  readonly #limitUsd: number;
  readonly #onCost: (cost: AgentCost) => void;
  readonly #state: { inFlight: number; largestTurnUsd: number; requests: number; spentUsd: number } = { inFlight: 0, largestTurnUsd: 0, requests: 0, spentUsd: 0 };

  constructor({ limitUsd, onCost }: BudgetInput) {
    this.#limitUsd = limitUsd;
    this.#onCost = onCost;
  }

  /** Whether no further request may start. */
  isSpent(): boolean {
    return this.#state.spentUsd >= this.#limitUsd;
  }

  /** The number of requests admitted. */
  readRequests(): number {
    return this.#state.requests;
  }

  /** The dollars spent so far. */
  readSpentUsd(): number {
    return this.#state.spentUsd;
  }

  /** Waits for room and admits one request, or refuses it once the budget is spent. */
  async admit(): Promise<Admission> {
    const attempt = Effect.sync(() => this.#tryAdmit());
    const schedule = Schedule.spaced(ADMIT_POLL_MS);
    const repeated = Effect.repeat(attempt, { schedule, until: isDecided });
    const result = await Effect.runPromise(repeated);

    if (result === 'waiting') {
      return 'refused';
    }

    return result;
  }

  /** Ends one admitted request, adds what it cost and reports the cost. */
  settle(cost: SettleInput): void {
    this.#state.inFlight -= 1;
    this.#state.spentUsd += cost.usd;
    this.#state.largestTurnUsd = Math.max(this.#state.largestTurnUsd, cost.usd);

    this.#onCost(cost);
  }

  #tryAdmit(): Attempt {
    if (this.isSpent()) {
      return 'refused';
    }

    if (!this.#hasRoom()) {
      return 'waiting';
    }

    this.#state.inFlight += 1;
    this.#state.requests += 1;

    return 'admitted';
  }

  #hasRoom(): boolean {
    if (this.#state.inFlight === 0) {
      return true;
    }

    const reserved = (this.#state.inFlight + 1) * this.#state.largestTurnUsd;

    return this.#state.spentUsd + reserved <= this.#limitUsd;
  }
}
