/** Building a `document` failure from a pack sync problem. */
import type { PackProblem } from '../../pack-sync/index.mts';
import type { DocumentProblem, Failure } from '../../report/index.mts';
import { DEFAULT_DOCUMENT_HELP } from './constants.mts';

/** Input of `buildPackFailure`. */
type BuildPackFailureInput = Readonly<{ problem: PackProblem }>;

/** Builds a `document` failure for a pack sync problem. */
export function buildPackFailure({ problem }: BuildPackFailureInput): Failure {
  const help = problem.help ?? DEFAULT_DOCUMENT_HELP;

  if (problem.line !== undefined) {
    const located: DocumentProblem = { line: problem.line, path: problem.path };

    return { code: 'document', document: located, help, message: problem.message };
  }

  const quoted = JSON.stringify(problem.path);
  const message = `${quoted}: ${problem.message}`;

  return { code: 'document', help, message };
}
