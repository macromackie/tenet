/** Running one agent job in a limiter slot, cancellable by a signal, as the gate runs a keeper's reading. */
import { type AgentRuntime, type Limiter, runCancellable } from '../../../agent/index.mts';
import type { AgentInput, AgentOutcome } from '../../../protocol/index.mts';

/** Input of `runInSlot`. */
export type RunInSlotInput = { readonly job: AgentInput; readonly limiter: Limiter; readonly runtime: AgentRuntime; readonly signal: AbortSignal };

/** Runs the job on the runtime in one of the limiter's slots, and ends it `cancelled` once `signal` aborts. */
export async function runInSlot({ job, limiter, runtime, signal }: RunInSlotInput): Promise<AgentOutcome> {
  async function runJob(): Promise<AgentOutcome> {
    return await runtime.runAgent(job);
  }

  async function runTask(): Promise<AgentOutcome> {
    return await runCancellable({ run: runJob, signal });
  }

  return await limiter.run({ runTask });
}
