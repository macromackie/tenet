/** Formatting a located `ContractProblem` as a single notice line. */
import { type ContractProblem, formatProblem } from '../../contracts/index.mts';

/** Input of `renderProblemLine`. */
type RenderProblemLineInput = Readonly<{ problem: ContractProblem }>;

/** Formats a located `ContractProblem` as one notice line. */
export function renderProblemLine({ problem }: RenderProblemLineInput): string {
  return formatProblem({ problem });
}
