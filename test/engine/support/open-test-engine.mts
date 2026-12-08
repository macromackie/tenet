/** Opening an `Engine` bound to a test `JobRunner` and default offline environment. */
import {
  type Engine,
  type EngineEnvironment,
  type JobRunner,
  openEngineWithRunner,
} from 'tenet/engine';
import { buildTestEnvironment } from './build-environment.mts';
import { createFakeRunner } from './create-fake-runner.mts';

/** Input of `openTestEngine`. */
export type OpenTestEngineInput = Readonly<{
  budgetUsd?: number;
  environment?: EngineEnvironment;
  isPrivate?: boolean;
  runner?: JobRunner;
  start: string;
}>;

/** Opens an `Engine` around `start` using `runner` (or a no-op fake runner) and offline defaults. */
export async function openTestEngine({
  budgetUsd,
  environment = buildTestEnvironment(),
  isPrivate = false,
  runner = createFakeRunner().runner,
  start,
}: OpenTestEngineInput): Promise<Engine> {
  if (budgetUsd === undefined) {
    return await openEngineWithRunner({ environment, isPrivate, runner, start });
  }

  return await openEngineWithRunner({ budgetUsd, environment, isPrivate, runner, start });
}
