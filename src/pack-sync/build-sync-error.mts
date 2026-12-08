/** Constructing a `PackSyncError` from a located problem description. */
import { type PackProblem, PackSyncError } from './types.mts';

/** Input of `buildSyncError`. */
type BuildSyncErrorInput = { readonly problem: PackProblem };

/** Build a `PackSyncError` carrying `problem` with a formatted diagnostic message. */
export function buildSyncError({ problem }: BuildSyncErrorInput): PackSyncError {
  const message = `${JSON.stringify(problem.path)}: ${problem.message}`;

  return new PackSyncError({ message, problem });
}
