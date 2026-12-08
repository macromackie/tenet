/** Attaching a help sentence to a `ContractProblem`. */
import { Option } from 'effect';
import { ContractProblem } from './problem.mts';

/** Input of `attachHelp`. */
type AttachHelpInput = Readonly<{ help: string; problem: ContractProblem }>;

/** Returns the same problem with a sentence that says what to do. */
export function attachHelp({ help, problem }: AttachHelpInput): ContractProblem {
  const guidance = Option.some(help);

  return new ContractProblem({
    column: problem.column,
    help: guidance,
    line: problem.line,
    message: problem.message,
    path: problem.path,
  });
}
