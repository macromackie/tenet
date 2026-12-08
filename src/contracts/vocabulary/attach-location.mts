/** Attaching a 1-based line and optional column to a `ContractProblem`. */
import { Option } from 'effect';
import { ContractProblem } from './problem.mts';

/** Input of `attachLocation`. */
type AttachLocationInput = Readonly<{ column: Option.Option<number>; line: number; problem: ContractProblem }>;

/** Returns the same problem located at 1-based `line` and optional `column`. */
export function attachLocation({ column, line, problem }: AttachLocationInput): ContractProblem {
  const lineNumber = Option.some(line);

  return new ContractProblem({
    column,
    help: problem.help,
    line: lineNumber,
    message: problem.message,
    path: problem.path,
  });
}
