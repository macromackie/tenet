/** Formatting a `ContractProblem` with its quoted path, line, column, and message. */
import { Option } from 'effect';
import type { ContractProblem } from './problem.mts';

/** Input of `formatProblem`. */
type FormatProblemInput = Readonly<{ problem: ContractProblem }>;

function renderLocation({ problem }: FormatProblemInput): string {
  const lineText = Option.map(problem.line, (value) => value.toString());
  const columnText = Option.map(problem.column, (value) => value.toString());
  const lines = Option.toArray(lineText);
  const columns = Option.toArray(columnText);
  const parts = [problem.path, ...lines, ...columns];

  return parts.join(':');
}

/** Formats a problem as its quoted location and message, such as `"CONTRACT.md:3:1": the clause has no sentence`. */
export function formatProblem({ problem }: FormatProblemInput): string {
  const location = renderLocation({ problem });
  const quoted = JSON.stringify(location);

  return `${quoted}: ${problem.message}`;
}
