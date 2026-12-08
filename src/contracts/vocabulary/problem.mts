/** Located problems for files that Tenet reads or writes. */
import { Data, Option } from 'effect';

/** Input of `createProblem`. */
type CreateProblemInput = Readonly<{
  column?: number;
  help?: string;
  line?: number;
  message: string;
  path: string;
}>;

/**
 * One located problem with a file Tenet reads or writes. `path` is relative to the project root when the file is
 * inside it. `line` and `column` are 1-based.
 */
export class ContractProblem extends Data.TaggedError('ContractProblem')<{
  readonly column: Option.Option<number>;
  readonly help: Option.Option<string>;
  readonly line: Option.Option<number>;
  readonly message: string;
  readonly path: string;
}> {}

/** Creates a problem for `path` with optional 1-based `line`, `column`, and `help`. */
export function createProblem({
  column,
  help,
  line,
  message,
  path,
}: CreateProblemInput): ContractProblem {
  const columnOption = Option.fromUndefinedOr(column);
  const helpOption = Option.fromUndefinedOr(help);
  const lineOption = Option.fromUndefinedOr(line);

  return new ContractProblem({
    column: columnOption,
    help: helpOption,
    line: lineOption,
    message,
    path,
  });
}
