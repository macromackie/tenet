/** Runs agent jobs against the local fake provider with a test key. */
import { Option } from 'effect';
import { TEST_PRICES } from './constants.mts';
import { type FakeTurn, startFakeProvider } from './fake-provider.mts';
import { runJobs, type RunJobsInput, type Scenario } from './run-jobs.mts';

/** Input of `runLiveScenario`. */
export type RunLiveScenarioInput = Pick<RunJobsInput, 'budgetUsd' | 'jobs' | 'stateDirectory'> & {
  /** A folder that receives a recording of each finished job. */
  readonly record?: string;
  readonly turns: readonly FakeTurn[];
};

/** What a live scenario produced. `served` lists the turn number of each chat request the fake answered. */
export type LiveScenario = Scenario & { readonly served: readonly number[] };

/** Starts the fake, runs the jobs against it and stops it. */
export async function runLiveScenario({ record, turns, ...input }: RunLiveScenarioInput): Promise<LiveScenario> {
  const fake = await startFakeProvider({ prices: TEST_PRICES, turns });
  const key = Option.some('test-key');
  const recording = Option.fromUndefinedOr(record);
  const replay = Option.none();

  try {
    const scenario = await runJobs({ ...input, baseUrl: fake.baseUrl, key, record: recording, replay });
    const served = fake.readRequests();

    return { ...scenario, served };
  } finally {
    await fake.close();
  }
}
