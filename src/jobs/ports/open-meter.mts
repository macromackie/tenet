/** Counting the model cost of one piece of work while other work runs at the same time. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { Option } from 'effect';
import type { AgentInput, AgentOutcome, RunAgent } from '../../protocol/index.mts';
import { runTraced, type TraceAttributes } from '../trace/index.mts';
import type { Measured, MeasureInput, Meter } from './types.mts';

function readOutcomeLabel(outcome: AgentOutcome): string {
  if ('failed' in outcome) {
    return outcome.failed.kind;
  }

  return 'submitted';
}

/** Builds post-execution trace attributes for one finished `model` span. */
function buildModelSpanAttributes(outcome: AgentOutcome): TraceAttributes {
  const { turns = 0 } = outcome;
  const result = readOutcomeLabel(outcome);

  return {
    cache_read_tokens: outcome.usage?.cacheReadTokens ?? 0,
    cost_usd: outcome.costUsd,
    input_tokens: outcome.usage?.inputTokens ?? 0,
    outcome: result,
    output_tokens: outcome.usage?.outputTokens ?? 0,
    turns,
  };
}

/** The running cost of one measured piece of work. */
class Tally {
  readonly #parent: Option.Option<Tally>;
  readonly #state: { costUsd: number } = { costUsd: 0 };

  constructor(parent: Option.Option<Tally>) {
    this.#parent = parent;
  }

  /** Adds the cost of one model job to this scope and every enclosing scope. */
  addCost(costUsd: number): void {
    this.#state.costUsd += costUsd;

    if (Option.isSome(this.#parent)) {
      this.#parent.value.addCost(costUsd);
    }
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
 * deep, adds its cost to that work (and any enclosing measured scope) and to no sibling work.
 */
export function openMeter(): OpenedMeter {
  const tallies = new AsyncLocalStorage<Tally>();

  async function measure<Value>({ run }: MeasureInput<Value>): Promise<Measured<Value>> {
    const store = tallies.getStore();
    const parent = Option.fromUndefinedOr(store);
    const tally = new Tally(parent);

    function readSpentUsd(): number {
      return tally.readCost();
    }

    async function runScoped(): Promise<Value> {
      return await run({ readSpentUsd });
    }

    const value = await tallies.run(tally, async () => await runScoped());

    return { costUsd: tally.readCost(), value };
  }

  function wrapAgent(runAgent: RunAgent): RunAgent {
    return async function runMetered(input: AgentInput): Promise<AgentOutcome> {
      async function callAgent(): Promise<AgentOutcome> {
        return await runAgent(input);
      }

      const outcome = await runTraced({
        attributes: { job: input.job, model: input.model, role: input.role },
        name: 'model',
        readAttributes: buildModelSpanAttributes,
        run: callAgent,
      });

      const tally = tallies.getStore();

      tally?.addCost(outcome.costUsd);

      return outcome;
    };
  }

  return { meter: { measure }, wrapAgent };
}
