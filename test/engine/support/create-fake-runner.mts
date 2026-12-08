/** Creating a fake in-process `JobRunner` that records calls and streams scripted protocol events. */
import type { JobRunner, RunJobRunnerInput } from 'tenet/engine';
import type { Event } from 'tenet/protocol';

/** One recorded invocation passed to a fake `JobRunner`. */
export type RecordedJobCall = Readonly<{
  allowModel: boolean;
  environment: RunJobRunnerInput['environment'];
  request: RunJobRunnerInput['request'];
}>;

/** Custom handler invoked by a fake `JobRunner` when scripted events are not sufficient. */
export type FakeRunnerHandler = (input: RunJobRunnerInput) => Promise<void> | void;

/** Fake `JobRunner` paired with the array of recorded job invocations. */
type FakeRunner = Readonly<{
  calls: readonly RecordedJobCall[];
  runner: JobRunner;
}>;

/** Input of `createFakeRunner`. */
export type CreateFakeRunnerInput = Readonly<{
  events?: readonly Event[];
  handler?: FakeRunnerHandler;
}>;

/** Creates a fake in-process `JobRunner` recording every call and emitting scripted `events` or running `handler`. */
export function createFakeRunner({ events = [], handler }: CreateFakeRunnerInput = {}): FakeRunner {
  const calls: RecordedJobCall[] = [];

  const runJob: JobRunner = async (input) => {
    calls.push({ allowModel: input.allowModel, environment: input.environment, request: input.request });

    if (handler !== undefined) {
      await handler(input);

      return;
    }

    for (const event of events) {
      input.emit(event);
    }
  };

  return { calls, runner: runJob };
}
