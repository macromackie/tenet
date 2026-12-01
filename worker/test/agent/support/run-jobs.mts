/** Runs agent jobs on a fresh runtime and collects what a test checks. */
import { Effect, type Option } from 'effect';
import { type AgentCost, type AgentRuntime, createAgentRuntime } from '../../../agent/index.mts';
import type { AgentInput, AgentOutcome } from '../../../protocol/index.mts';
import { buildJob, type BuildJobInput } from './build-job.mts';
import { CallLog } from './call-log.mts';
import { UNREACHABLE_URL } from './constants.mts';

/** What a scenario produced. */
export type Scenario = {
  readonly costs: readonly AgentCost[];
  readonly outcomes: readonly AgentOutcome[];
  readonly requests: number;
  readonly spentUsd: number;
  readonly stateDirectory: string;
};

/** Input of `runJobs`. */
export type RunJobsInput = {
  readonly baseUrl?: string;
  readonly budgetUsd?: number;
  /** True runs every job at once; false runs them in order, so a later job sees what an earlier one left. */
  readonly isParallel?: boolean;
  readonly jobs: readonly BuildJobInput[];
  readonly key: Option.Option<string>;
  readonly record: Option.Option<string>;
  readonly replay: Option.Option<string>;
  readonly run?: string;
  readonly stateDirectory: string;
};

type RunEachInput = { readonly isParallel: boolean; readonly jobs: readonly AgentInput[]; readonly runtime: AgentRuntime };

async function runEach({ jobs, isParallel, runtime }: RunEachInput): Promise<readonly AgentOutcome[]> {
  // One at a time, or every job at once.
  const concurrency = Number(isParallel) * jobs.length + 1;
  const running = Effect.forEach(jobs, (job) => Effect.promise(async () => await runtime.runAgent(job)), { concurrency });

  return await Effect.runPromise(running);
}

/** Opens a runtime with the given settings, runs the jobs, closes it and reports what happened. */
export async function runJobs({ baseUrl = UNREACHABLE_URL, budgetUsd = 1, jobs, key, isParallel = false, record, replay, run = 'run-1', stateDirectory }: RunJobsInput): Promise<Scenario> {
  const costs = new CallLog<AgentCost>();

  function onCost(cost: AgentCost): void {
    costs.record(cost);
  }

  const runtime = createAgentRuntime({ baseUrl, budgetUsd, key, onCost, record, replay, run, stateDirectory });
  const built = jobs.map((job) => buildJob(job));
  const outcomes = await runEach({ isParallel, jobs: built, runtime });

  await runtime.close();

  return { costs: costs.readEntries(), outcomes, requests: runtime.readRequests(), spentUsd: runtime.readSpentUsd(), stateDirectory };
}
