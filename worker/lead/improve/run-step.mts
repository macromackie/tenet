import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { StepFailure, StepName } from './types.mts';

/** Input of `runStep`: the step port to run, its input, and its name for the failure. */
type RunStepInput<Input, Value> = {
  readonly input: Input;
  readonly name: StepName;
  readonly run: (input: Input) => Promise<Result.Result<Value, string>>;
};

/** Runs one step of a round. A failure the step returns and a throw both become a failure that names the step. */
export async function runStep<Input, Value>({ input, name, run }: RunStepInput<Input, Value>): Promise<Result.Result<Value, StepFailure>> {
  async function callStep(): Promise<Result.Result<Value, string>> {
    return await run(input);
  }

  const settled = await settle({ run: callStep });
  const thrown = Result.mapError(settled, (error) => error.message);
  const returned = Result.flatMap(thrown, (result) => result);

  return Result.mapError(returned, (reason) => ({ reason, step: name }));
}
