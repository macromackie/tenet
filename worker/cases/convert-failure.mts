import { Data } from 'effect';

/** A rejection that was not an `Error`, kept as the cause. */
class AttemptFailure extends Data.TaggedError('AttemptFailure')<{
  readonly cause: unknown;
  readonly message: string;
}> {}

/** Keep an `Error` as it is, and wrap any other thrown value as the cause of an `AttemptFailure`. */
export function convertFailure(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }

  return new AttemptFailure({ cause: error, message: 'the operation failed' });
}
