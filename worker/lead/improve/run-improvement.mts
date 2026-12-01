import { Option } from 'effect';
import { rankPieces } from './rank-pieces.mts';
import { readStop, type ReadStopInput } from './read-stop.mts';
import { runPieceImprovement } from './run-piece-improvement.mts';
import { sumFunnel } from './sum-funnel.mts';
import type { ImproveReport, ImproveSteps, LoopPiece, RankContext, Round, StopReason } from './types.mts';

/** Input of the hook told of every finished round: all rounds so far, in order. */
export type OnRoundInput = { readonly rounds: readonly Round[] };

/**
 * Input of `runImprovement`. `hasBudget` is asked before every round, `signal` cancels the run between rounds, and `onRound`
 * hears of each finished round, so a cancelled run can report what finished.
 */
type RunImprovementInput = ReadStopInput &
  RankContext & { readonly onRound: (input: OnRoundInput) => void; readonly pieces: readonly LoopPiece[]; readonly steps: ImproveSteps };

type VisitPiecesInput = ReadStopInput & Pick<RunImprovementInput, 'onRound' | 'pieces' | 'steps'>;

type Visited = { readonly rounds: readonly Round[]; readonly stopped: StopReason };

/** Runs one round on each piece in order until the budget is spent, the run is cancelled, or every piece is visited. */
async function visitPieces({ hasBudget, onRound, pieces, signal, steps }: VisitPiecesInput): Promise<Visited> {
  const rounds: Round[] = [];

  for (const piece of pieces) {
    const stop = readStop({ hasBudget, signal });

    if (Option.isSome(stop)) {
      return { rounds, stopped: stop.value };
    }

    // oxlint-disable-next-line no-await-in-loop -- Rounds run in turn, because the budget is asked again before each one.
    const round = await runPieceImprovement({ piece, steps });

    rounds.push(round);
    onRound({ rounds });
  }

  return { rounds, stopped: 'done' };
}

/**
 * `tenet improve`: ranks the pieces weakest first, then runs one round on each in that order until the budget is
 * spent or the run is cancelled. It returns the funnel and emits no funnel event; the steps emit their own events.
 */
export async function runImprovement({ hasBudget, model, onRound, pieces, runAgent, signal, steps }: RunImprovementInput): Promise<ImproveReport> {
  const ranked = await rankPieces({ model, pieces, runAgent });
  const visited = await visitPieces({ hasBudget, onRound, pieces: ranked.pieces, signal, steps });
  const funnel = sumFunnel({ rounds: visited.rounds });

  return { costUsd: ranked.costUsd, funnel, rounds: visited.rounds, stopped: visited.stopped };
}
