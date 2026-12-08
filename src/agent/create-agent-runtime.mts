/** The agent runtime of one run: the only code that talks to a model. */
import type { AgentInput, AgentOutcome } from '../protocol/index.mts';
import { AgentRun } from './agent-run.mts';
import type { AgentRuntime, AgentRuntimeInput } from './types.mts';

/**
 * Creates the runtime of one run. With a replay folder every turn comes from recordings; with a key, from the
 * provider; with neither, every job fails with `no_model` and no request is made. One budget covers every job.
 */
export function createAgentRuntime(runtime: AgentRuntimeInput): AgentRuntime {
  const run = new AgentRun(runtime);

  async function runAgent(input: AgentInput): Promise<AgentOutcome> {
    return await run.runAgent(input);
  }

  async function close(): Promise<void> {
    await run.close();
  }

  function readRequests(): number {
    return run.budget.readRequests();
  }

  function readSpentUsd(): number {
    return run.budget.readSpentUsd();
  }

  return { close, readRequests, readSpentUsd, runAgent };
}
