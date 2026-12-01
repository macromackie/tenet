import { Result } from 'effect';
import type { Contract } from '../../protocol/index.mts';
import { EMPTY_TALLY } from './constants.mts';
import { endRound } from './end-round.mts';
import { findBugs } from './find-bugs.mts';
import { runStep } from './run-step.mts';
import type { ImproveSteps, LoopPiece, Round, StepFailure } from './types.mts';

/** Input of `runPieceImprovement`. */
type RunPieceImprovementInput = { readonly piece: LoopPiece; readonly steps: ImproveSteps };

/** Input of `prepareContract`: the piece and the steps, as for `runPieceImprovement`. */
type PrepareContractInput = RunPieceImprovementInput;

/** The first two steps of a round: draft or maintain the piece's contract, then sharpen it. */
async function prepareContract({ piece, steps }: PrepareContractInput): Promise<Result.Result<Contract, StepFailure>> {
  const drafted = await runStep({ input: { piece }, name: 'draft', run: steps.writeContract });

  if (Result.isFailure(drafted)) {
    return Result.fail(drafted.failure);
  }

  return await runStep({ input: { contract: drafted.success }, name: 'sharpen', run: steps.updateClauses });
}

/**
 * One round on one piece: draft or maintain its contract, sharpen, examine, find, judge, fix. Each step is a port. A
 * step that fails or throws ends the round, and the round records it with what it counted so far. It never throws.
 */
export async function runPieceImprovement({ piece, steps }: RunPieceImprovementInput): Promise<Round> {
  const { path } = piece;
  const prepared = await prepareContract({ piece, steps });

  if (Result.isFailure(prepared)) {
    return endRound({ failure: prepared.failure, path, tally: EMPTY_TALLY });
  }

  const contract = prepared.success;
  const examined = await runStep({ input: { contract }, name: 'examine', run: steps.gradeClauses });

  if (Result.isFailure(examined)) {
    return endRound({ failure: examined.failure, path, tally: EMPTY_TALLY });
  }

  return await findBugs({ clauses: examined.success, contract, path, steps, tally: { ...EMPTY_TALLY, clausesPassed: examined.success.length } });
}
