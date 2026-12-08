/** Counting the model cost of one piece of work while other work runs at the same time. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AgentInput, AgentOutcome, RunAgent } from '../../protocol/index.mts';
import { runTraced } from '../trace/index.mts';
import type { Measured, MeasureInput, Meter } from './types.mts';

/** The running cost of one measured piece of work. */
class Tally {
  readonly #state: { costUsd: number } = { costUsd: 0 };

  /** Adds the cost of one model job. */
  addCost(costUsd: number): void {
    this.#state.costUsd += costUsd;
  }

  /** The cost added so far. */
  readCost(): number {
    return this.#state.costUsd;
  }
}

/** A meter, and the wrapper that makes an agent runtime report its costs to it. */
export type OpenedMeter = {
  readonly meter: Meter;
  /** Wraps an agent runtime so the cost of each of its jobs is added to the work that started it. */
  readonly wrapAgent: (runAgent: RunAgent) => RunAgent;
};

/**
 * Opens a meter. `measure` runs work in its own async context, so a model job started anywhere inside it, however
 * deep, adds its cost to that work and to no other.
 */
export function openMeter(): OpenedMeter {
  const tallies = new AsyncLocalStorage<Tally>();

  async function measure<Value>({ run }: MeasureInput<Value>): Promise<Measured<Value>> {
    const tally = new Tally();
    const value = await tallies.run(tally, run);

    return { costUsd: tally.readCost(), value };
  }

  function wrapAgent(runAgent: RunAgent): RunAgent {
    return async function runMetered(input: AgentInput): Promise<AgentOutcome> {
      async function callAgent(): Promise<AgentOutcome> {
        return await runAgent(input);
      }

      const outcome = await runTraced({
        attributes: { model: input.model, role: input.role },
        name: 'model',
        run: callAgent,
      });

      const tally = tallies.getStore();

      tally?.addCost(outcome.costUsd);

      return outcome;
    };
  }

  return { meter: { measure }, wrapAgent };
}
