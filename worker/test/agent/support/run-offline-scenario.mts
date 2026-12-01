/** Runs agent jobs with neither a key nor a replay folder, and with the network turned off. */
import { Option } from 'effect';
import { runJobs, type RunJobsInput, type Scenario } from './run-jobs.mts';
import { runWithoutNetwork } from './run-without-network.mts';

/** Input of `runOfflineScenario`. */
export type OfflineScenarioInput = Pick<RunJobsInput, 'jobs' | 'stateDirectory'>;

/** Every job fails before any request, because nothing can serve a model turn. */
export async function runOfflineScenario(input: OfflineScenarioInput): Promise<Scenario> {
  const none = Option.none();

  async function runWork(): Promise<Scenario> {
    return await runJobs({ ...input, key: none, record: none, replay: none });
  }

  return await runWithoutNetwork({ runWork });
}
