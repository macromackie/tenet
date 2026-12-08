/** Building a generic structured `Failure`. */
import type { Failure } from '../../report/index.mts';

/** Input of `buildFailure`. */
type BuildFailureInput = Readonly<{ code: string; help: string; message: string }>;

/** Builds a failure with a stable snake-case code, a message, and actionable help. */
export function buildFailure({ code, help, message }: BuildFailureInput): Failure {
  return { code, help, message };
}
