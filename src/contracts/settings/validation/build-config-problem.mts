/** Building a line-located `ContractProblem` for `tenet.toml`. */
import { Option } from 'effect';
import { attachLocation, type ContractProblem, createProblem } from '../../vocabulary/index.mts';
import { CONFIG_FILE } from '../constants.mts';

/** Input of `buildConfigProblem`. */
type BuildConfigProblemInput = Readonly<{ line: number; message: string }>;

/** Creates a `ContractProblem` for `tenet.toml` located at 1-based `line`. */
export function buildConfigProblem({ line, message }: BuildConfigProblemInput): ContractProblem {
  const base = createProblem({ message, path: CONFIG_FILE });
  const noColumn = Option.none<number>();

  return attachLocation({ column: noColumn, line, problem: base });
}
