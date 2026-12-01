import { Option, Result } from 'effect';
import type { FoundCandidate } from '../find/index.mts';
import type { FixTarget } from '../fix/index.mts';
import { runStep } from './run-step.mts';
import type { ImproveSteps, StepFailure } from './types.mts';

/** Input of `judgeCandidates`. */
type JudgeCandidatesInput = { readonly candidates: readonly FoundCandidate[]; readonly steps: ImproveSteps };

/** The confirmed bugs as fix targets, and the judge step that failed, none when every candidate was settled. */
type Judged = { readonly failure: Option.Option<StepFailure>; readonly targets: readonly FixTarget[] };

const NO_FAILURE = Option.none<StepFailure>();

/** Settles each candidate in turn and keeps the confirmed bugs. The first failed judge step stops the judging. */
export async function judgeCandidates({ candidates, steps }: JudgeCandidatesInput): Promise<Judged> {
  const targets: FixTarget[] = [];

  for (const candidate of candidates) {
    // oxlint-disable-next-line no-await-in-loop -- Candidates are settled in turn, because a failed judge step ends the round.
    const judged = await runStep({ input: { candidate }, name: 'judge', run: steps.judgeCandidate });

    if (Result.isFailure(judged)) {
      const failure = Option.some(judged.failure);

      return { failure, targets };
    }

    if (judged.success.shouldFix) {
      targets.push({ clause: candidate.clause, contract: candidate.contract, findings: candidate.findings });
    }
  }

  return { failure: NO_FAILURE, targets };
}
