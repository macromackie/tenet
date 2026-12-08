/** Building a `document` failure from a `ContractProblem`. */
import { Option } from 'effect';
import type { ContractProblem } from '../../contracts/index.mts';
import type { DocumentProblem, Failure } from '../../report/index.mts';
import { DEFAULT_DOCUMENT_HELP } from './constants.mts';
import { renderProblemLine } from './render-problem-line.mts';

/** Input of `buildDocumentFailure`. */
type BuildDocumentFailureInput = Readonly<{ problem: ContractProblem }>;

type BuildLocatedInput = Readonly<{ column: Option.Option<number>; line: number; path: string }>;

function buildLocated({ column, line, path }: BuildLocatedInput): DocumentProblem {
  if (Option.isSome(column)) {
    return { column: column.value, line, path };
  }

  return { line, path };
}

/** Builds a `document` failure for a file Tenet could not read or write, with line/column when known. */
export function buildDocumentFailure({ problem }: BuildDocumentFailureInput): Failure {
  const help = Option.getOrElse(problem.help, () => DEFAULT_DOCUMENT_HELP);

  if (Option.isSome(problem.line)) {
    const located = buildLocated({ column: problem.column, line: problem.line.value, path: problem.path });

    return { code: 'document', document: located, help, message: problem.message };
  }

  const rendered = renderProblemLine({ problem });

  return { code: 'document', help, message: rendered };
}
