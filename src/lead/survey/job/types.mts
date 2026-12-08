/** Types every lead job shares: its ports, a shown file, and its outcome. */

import type { AgentFailure, Emit, RunAgent, Tool } from '../../../protocol/index.mts';

/**
 * The ports every lead job uses. `runAgent` is the only call that reaches a model. `tools` are the tools the model
 * may call besides its submit tool, such as `read`.
 */
export type LeadPorts = {
  readonly emit: Emit;
  readonly model: string;
  readonly runAgent: RunAgent;
  readonly tools: readonly Tool[];
};

/** One file shown in a prompt. `text` is its content cut to a bound, and `bytes` its whole size. */
export type ShownFile = { readonly bytes: number; readonly path: string; readonly text: string };

/** The outcome of one lead job: the accepted submission, or why there is none. */
export type LeadJobOutcome<Value> =
  | { readonly accepted: Value; readonly costUsd: number }
  | { readonly costUsd: number; readonly failed: AgentFailure };
