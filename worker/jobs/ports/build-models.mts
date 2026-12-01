/** The keepers and the examiner of a job, on its agent runtime. */
import { createLimiter } from '../../agent/index.mts';
import { createKeepers } from '../../keeper/index.mts';
import type { Contract, Emit, Request, RunAgent, RunIsolated } from '../../protocol/index.mts';
import { buildExaminer } from './build-examiner.mts';
import { buildOpenTree } from './build-open-tree.mts';
import type { AppointInput, Models, Spend } from './types.mts';

/** At most this many keeper and examiner jobs run at once, across every contract of the job. */
const MAX_KEEPER_JOBS = 16;

/**
 * Input of `buildModels`. `readSpend` reads what the agent runtime has spent so far. `emit` is the keepers' routed emit,
 * and `runIsolated` the job's sandbox.
 */
type BuildModelsInput = {
  readonly emit: Emit;
  readonly readSpend: () => Spend;
  readonly request: Request;
  readonly runAgent: RunAgent;
  readonly runIsolated: RunIsolated;
};

/**
 * Builds one keeper per contract, with the real sandbox and case views, and the examiner. The keepers' top-level jobs
 * and the examiner's jobs are bounded by one limiter. The budget is spent once the runtime has spent the request's `budget_usd`, and what is left is read from what the runtime spent. Keepers appointed
 * later share the limiter, so the bound holds across them.
 */
export function buildModels({ emit, readSpend, request, runAgent, runIsolated }: BuildModelsInput): Models {
  const { root, settings, state_dir: stateDirectory } = request;
  const limiter = createLimiter({ maxJobs: MAX_KEEPER_JOBS });
  const openTree = buildOpenTree({ stateDirectory });
  const examiner = buildExaminer({ limiter, request, runAgent });

  function isSpent(): boolean {
    return readSpend().costUsd >= settings.budget_usd;
  }

  function readSpentUsd(): number {
    return readSpend().costUsd;
  }

  function readLeftUsd(): number {
    return settings.budget_usd - readSpentUsd();
  }

  function assignKeepers(input: AppointInput): Models {
    const keepers = createKeepers({ contracts: input.contracts, emit, limiter, model: settings.models.keeper, openTree, root, runAgent, runIsolated, stateDirectory });

    return { assignKeepers, budget: { isSpent, readLeftUsd, readSpentUsd }, examiner, keepers, runAgent };
  }

  const contracts: readonly Contract[] = request.contracts;

  return assignKeepers({ contracts });
}
