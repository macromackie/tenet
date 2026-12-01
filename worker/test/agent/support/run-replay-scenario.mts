/** Replays agent jobs of the `keepers/refunds` conversation from recordings, with the network turned off. */
import { Effect, Option } from 'effect';
import type { AgentInput } from '../../../protocol/index.mts';
import { buildJob } from './build-job.mts';
import { runJobs, type RunJobsInput, type Scenario } from './run-jobs.mts';
import { runWithoutNetwork } from './run-without-network.mts';
import { type TestTurn, writeTestRecording } from './write-test-recording.mts';

/** The recording of the scenario's job with this name. */
export type ScenarioRecording = { readonly job: string; readonly turns: readonly TestTurn[] };

/** Input of `runReplayScenario`. */
export type RunReplayScenarioInput = Pick<RunJobsInput, 'jobs' | 'isParallel' | 'run' | 'stateDirectory'> & {
  readonly folder: string;
  readonly recordings: readonly ScenarioRecording[];
};

type WriteScenarioRecordingInput = { readonly built: readonly AgentInput[]; readonly folder: string; readonly recording: ScenarioRecording };

/** Writes a recording for the first job with its name. */
async function writeScenarioRecording({ built, folder, recording }: WriteScenarioRecordingInput): Promise<void> {
  const input = built.find((job) => job.job === recording.job);

  if (input !== undefined) {
    await writeTestRecording({ folder, input, turns: recording.turns });
  }
}

/** Writes the recordings into `folder` and replays the jobs. Any network use fails the job. */
export async function runReplayScenario({ folder, recordings, ...input }: RunReplayScenarioInput): Promise<Scenario> {
  const built = input.jobs.map((job) => buildJob(job));
  const writing = Effect.forEach(recordings, (recording) => Effect.promise(async () => await writeScenarioRecording({ built, folder, recording })), { concurrency: 1 });

  await Effect.runPromise(writing);

  const replay = Option.some(folder);
  const none = Option.none();

  async function runWork(): Promise<Scenario> {
    return await runJobs({ ...input, key: none, record: none, replay });
  }

  return await runWithoutNetwork({ runWork });
}
