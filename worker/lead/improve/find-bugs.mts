import { Option, Result } from 'effect';
import type { Contract } from '../../protocol/index.mts';
import type { FixTarget } from '../fix/index.mts';
import { endRound } from './end-round.mts';
import { judgeCandidates } from './judge-candidates.mts';
import { runStep } from './run-step.mts';
import type { ImproveSteps, Round, StepFailure, Tally } from './types.mts';

/** Input of `findBugs`. `clauses` passed their exam, and `tally` is what the round counted so far. */
type FindBugsInput = {
  readonly clauses: readonly string[];
  readonly contract: Contract;
  readonly path: string;
  readonly steps: ImproveSteps;
  readonly tally: Tally;
};

const NO_FAILURE = Option.none<StepFailure>();

type PatchConfirmedInput = Pick<FindBugsInput, 'path' | 'steps' | 'tally'> & { readonly targets: readonly FixTarget[] };

/** The last step of a round: fix the confirmed bugs. No bug means no fix step. */
async function patchConfirmed({ path, steps, tally, targets }: PatchConfirmedInput): Promise<Round> {
  if (targets.length === 0) {
    return { failure: NO_FAILURE, path, tally };
  }

  const fixed = await runStep({ input: { targets }, name: 'fix', run: steps.patchBugs });

  if (Result.isFailure(fixed)) {
    return endRound({ failure: fixed.failure, path, tally });
  }

  return { failure: NO_FAILURE, path, tally: { ...tally, fixesKept: fixed.success.kept.length } };
}

/** The second half of a round: find candidates, judge each, and fix the confirmed bugs. No bug means no fix step. */
export async function findBugs({ clauses, contract, path, steps, tally }: FindBugsInput): Promise<Round> {
  const found = await runStep({ input: { clauses, contract }, name: 'find', run: steps.findCandidates });

  if (Result.isFailure(found)) {
    return endRound({ failure: found.failure, path, tally });
  }

  const judged = await judgeCandidates({ candidates: found.success, steps });
  const confirmed = { ...tally, bugsConfirmed: judged.targets.length, candidates: found.success.length };

  if (Option.isSome(judged.failure)) {
    return endRound({ failure: judged.failure.value, path, tally: confirmed });
  }

  return await patchConfirmed({ path, steps, tally: confirmed, targets: judged.targets });
}
