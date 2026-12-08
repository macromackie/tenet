/** The work of `improve`: one round on each piece, weakest first, until the budget is spent or the job is cancelled. */
import { Option, Result } from 'effect';
import { type OnRoundInput, type Round, runImprovement, type Sorted, sumFunnel } from '../../../lead/index.mts';
import type { Emit, JobError, Request } from '../../../protocol/index.mts';
import { listRunContracts } from '../list-run-contracts.mts';
import type { LeadWorkInput } from '../open-lead-job.mts';
import { sortNamedPaths } from '../sort-named-paths.mts';
import { buildImproveSteps } from './build-improve-steps.mts';
import { LoopState } from './loop-state.mts';
import { readLoopPieces } from './read-loop-pieces.mts';

/** Input of `FunnelReport`. `signal` cancels the job. */
type FunnelReportInput = { readonly emit: Emit; readonly signal: AbortSignal };

/** Input of `FunnelReport.keep`. */
type KeepInput = { readonly rounds: readonly Round[] };

/** Input of `FunnelReport.end`. */
type EndInput = { readonly rounds: readonly Round[]; readonly stopped: string };

/**
 * Sends the one `funnel` event of an `improve` job. It holds the rounds finished so far, and sends their funnel at
 * once when the job is cancelled, so a cancelled run reports what finished even when a round never returns.
 */
class FunnelReport {
  readonly #emit: Emit;
  readonly #state: { isSent: boolean; rounds: readonly Round[] } = { isSent: false, rounds: [] };

  constructor({ emit, signal }: FunnelReportInput) {
    this.#emit = emit;

    signal.addEventListener('abort', () => {
      this.#send();
    }, { once: true });
  }

  /** Keeps the rounds finished so far. */
  keep({ rounds }: KeepInput): void {
    this.#state.rounds = rounds;
  }

  /** Reports the failed rounds and the stop, then the funnel, unless a cancel sent it already. */
  end({ rounds, stopped }: EndInput): void {
    for (const round of rounds) {
      if (Option.isSome(round.failure)) {
        const { reason, step } = round.failure.value;

        this.#emit({ event: 'progress', text: `${round.path}: the ${step} step failed: ${reason}` });
      }
    }

    if (stopped !== 'done') {
      this.#emit({ event: 'progress', text: `improve stopped before every piece was visited: ${stopped}` });
    }

    this.#state.rounds = rounds;

    this.#send();
  }

  #send(): void {
    if (this.#state.isSent) {
      return;
    }

    this.#state.isSent = true;
    const { bugsConfirmed, candidates, clausesPassed, fixesKept, piecesVisited } = sumFunnel({ rounds: this.#state.rounds });

    this.#emit({ bugs_confirmed: bugsConfirmed, candidates, clauses_passed: clausesPassed, event: 'funnel', fixes_kept: fixesKept, pieces_visited: piecesVisited });
  }
}

/** Input of `runWeakestImprovement`. */
type RunWeakestImprovementInput = LeadWorkInput & { readonly request: Request<'improve'> };

/** Input of `runRounds`. */
type RunRoundsInput = RunWeakestImprovementInput & { readonly sorted: Sorted };

/** At most this many pieces run through draft/sharpen/examine/find/judge concurrently in `tenet improve`. */
const PARALLEL_IMPROVE_PIECES = 2;

/** Ranks the pieces and runs the rounds, then reports them. */
async function runRounds({ home, lead, models, ports, request, sorted }: RunRoundsInput): Promise<void> {
  const { files, paths } = request.payload;
  const contracts = await listRunContracts({ contracts: request.contracts, files, home, ports });
  const state = new LoopState({ contracts, models });
  const pieces = await readLoopPieces({ contracts: request.contracts, order: sorted.order, paths, root: ports.root });
  const steps = buildImproveSteps({ context: { files, home, lead, order: sorted.order, ports, state }, pieceCount: pieces.length });

  function hasBudget(): boolean {
    const isWrapUp = ports.isWrapUp?.() ?? false;

    return !models.budget.isSpent() && !isWrapUp;
  }

  const funnel = new FunnelReport({ emit: ports.emit, signal: ports.signal });

  function onRound({ rounds }: OnRoundInput): void {
    funnel.keep({ rounds });
  }

  const report = await runImprovement({
    hasBudget,
    maxParallelPieces: PARALLEL_IMPROVE_PIECES,
    model: lead.model,
    onRound,
    pieces,
    runAgent: lead.runAgent,
    signal: ports.signal,
    steps,
  });

  funnel.end(report);
}

/**
 * Sorts the named paths into pieces, which emits a `piece` event each, then ranks the pieces with no contract and the
 * contracts under the paths weakest first, and runs one round on each in that order: draft or keep its contract,
 * sharpen and examine, find, judge, fix.
 */
export async function runWeakestImprovement(input: RunWeakestImprovementInput): Promise<Option.Option<JobError>> {
  const sorted = await sortNamedPaths(input);

  if (Result.isFailure(sorted)) {
    return Option.some(sorted.failure);
  }

  await runRounds({ ...input, sorted: sorted.success });

  return Option.none();
}
