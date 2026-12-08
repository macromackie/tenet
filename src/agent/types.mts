/** Types of the agent runtime that callers outside this folder use. */
import type { Option } from 'effect';
import type { AgentInput, RunAgent } from '../protocol/index.mts';

/** The spend of one model turn, which `jobs/` turns into a `cost` event. */
export type AgentCost = { readonly model: string; readonly role: AgentInput['role']; readonly usd: number };

/** Input of `createAgentRuntime`. */
export type AgentRuntimeInput = {
  /** The provider's OpenAI-compatible base URL. */
  readonly baseUrl: string;
  /** One dollar budget for every agent of the run. */
  readonly budgetUsd: number;
  /** The provider key. None means no live model. */
  readonly key: Option.Option<string>;
  /** Called after each model turn with what it cost. */
  readonly onCost: (cost: AgentCost) => void;
  /** A folder that receives a recording of each finished job. */
  readonly record: Option.Option<string>;
  /** A folder of recordings that serves every model turn instead of the provider. */
  readonly replay: Option.Option<string>;
  /** The run id that names forks, so a restarted run finds its saved turns. */
  readonly run: string;
  /** The state directory. A conversation key is a folder under it. */
  readonly stateDirectory: string;
};

/** The agent runtime of one run. */
export type AgentRuntime = {
  /** Closes every open conversation. Jobs still running end as `cancelled`. */
  readonly close: () => Promise<void>;
  /** The number of model requests this process started. */
  readonly readRequests: () => number;
  /** The dollars this process spent. */
  readonly readSpentUsd: () => number;
  /** Runs one agent job to its submission. */
  readonly runAgent: RunAgent;
};

/** Input of `Limiter.run`. */
export type RunInput<Value> = { readonly runTask: () => Promise<Value> };

/** Runs at most a fixed number of tasks at a time. */
export type Limiter = {
  /** Runs `runTask` once a slot is free and frees the slot when it settles. */
  readonly run: <Value>(input: RunInput<Value>) => Promise<Value>;
};
