/** The agent runtime, keepers and examiner of a job, when a key or a replay folder is set. */
import { env } from 'node:process';
import { Option } from 'effect';
import { type AgentCost, type AgentSettings, createAgentRuntime, readAgentSettings } from '../../agent/index.mts';
import { hashBytes } from '../../cases/index.mts';
import type { Emit, Request, RunIsolated } from '../../protocol/index.mts';
import { buildModels } from './build-models.mts';
import type { OpenedMeter } from './open-meter.mts';
import type { Models, Spend } from './types.mts';

/** Input of `openModels`. `emit` is the keepers' routed emit, and `runIsolated` the job's sandbox. */
type OpenModelsInput = {
  readonly emit: Emit;
  readonly request: Request;
  readonly runIsolated: RunIsolated;
  readonly wrapAgent: OpenedMeter['wrapAgent'];
};

/** Input of `openRuntime`: the input of `openModels`, and the agent settings it read. */
type OpenRuntimeInput = OpenModelsInput & { readonly agent: AgentSettings };

/** The models of a job and how to close them. */
type OpenedModels = { readonly close: () => Promise<void>; readonly models: Models; readonly readSpend: () => Spend };

/** Input of `readRunId`. */
type ReadRunIdInput = { readonly request: Request };

/** The run id: the hash of the job, its payload and its contracts, so the same command resumes the same run. */
function readRunId({ request }: ReadRunIdInput): string {
  const identity = JSON.stringify({ contracts: request.contracts, job: request.job, payload: request.payload });

  const bytes = Buffer.from(identity, 'utf-8');

  return hashBytes({ bytes });
}

/** Input of `onCost`: one cost the agent runtime reports. */
type OnCostInput = AgentCost;

/**
 * Opens the agent runtime and builds the keepers and the examiner on it. Each model turn's cost is a `cost` event, and
 * each agent job's cost is counted against the clause that started it.
 */
function openRuntime({ agent, emit, request, runIsolated, wrapAgent }: OpenRuntimeInput): OpenedModels {
  function onCost({ model, role, usd }: OnCostInput): void {
    emit({ event: 'cost', model, role, usd });
  }

  const run = readRunId({ request });
  const runtime = createAgentRuntime({ ...agent, budgetUsd: request.settings.budget_usd, onCost, run, stateDirectory: request.state_dir });

  function readSpend(): Spend {
    return { costUsd: runtime.readSpentUsd(), requests: runtime.readRequests() };
  }

  const runAgent = wrapAgent(runtime.runAgent);
  const models = buildModels({ emit, readSpend, request, runAgent, runIsolated });

  return { close: runtime.close, models, readSpend };
}

/** Opens the models when a key or a replay folder is set. */
export function openModels(input: OpenModelsInput): Option.Option<OpenedModels> {
  const agent = readAgentSettings({ env });
  const reachable = Option.orElse(agent.key, () => agent.replay);

  return Option.map(reachable, () => openRuntime({ ...input, agent }));
}
