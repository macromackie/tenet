/** Creates a `Failure` record with a stable code, explanation, and help line. */
import type { Failure } from '../../report/index.mts';

/** Input of `buildFailure`. */
type BuildFailureInput = Readonly<{
  code: string;
  help: string;
  message: string;
}>;

/** Creates a failure record with a stable code, explanation, and recovery help. */
export function buildFailure({ code, help, message }: BuildFailureInput): Failure {
  return { code, help, message };
}
