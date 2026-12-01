/** The finding of a failing check when no keeper explains it. */
import type { CheckRun, Clause, Contract, Finding } from '../../protocol/index.mts';

/** How many characters of the check's output the finding keeps, from the end. */
const TAIL_LENGTH = 2_000;

/** Input of `buildTailFinding`. */
type BuildTailFindingInput = { readonly clause: Clause; readonly contract: Contract; readonly run: CheckRun };

/**
 * Builds the finding of a failing check from its own output. A check that named its spans with `TENET_FINDING`
 * keeps them. Otherwise the finding points at the clause's heading and carries the tail of the output.
 */
export function buildTailFinding({ clause, contract, run }: BuildTailFindingInput): readonly Finding[] {
  if (run.findings.length > 0) {
    return run.findings;
  }

  const label = `the check ${run.run.join(' ')} failed`;
  const observed = run.output.slice(-TAIL_LENGTH);

  return [{ label, line: clause.line, observed, path: `${contract.dir}/CONTRACT.md` }];
}
