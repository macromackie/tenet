/** Opening a project into an `Engine` handle bound to the default in-process job runner. */
import { openEngineWithRunner } from './open-engine-with-runner.mts';
import { runInProcessJob } from './run-in-process-job.mts';
import type { Engine, OpenEngineInput } from './types.mts';

/** Opens the project around `start` with the default in-process job runner. */
export async function openEngine(input: OpenEngineInput): Promise<Engine> {
  return await openEngineWithRunner({ ...input, runner: runInProcessJob });
}
