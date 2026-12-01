/** The events an `improve` run ends with: why rounds failed, then the one `funnel` event. */
import { Option } from 'effect';
import { type Round, sumFunnel } from '../../../lead/index.mts';
import type { Emit } from '../../../protocol/index.mts';

/** Input of `FunnelReport`. `signal` cancels the job. */
type FunnelReportInput = { readonly emit: Emit; readonly signal: AbortSignal };

/** Input of `FunnelReport.keep`. */
type KeepInput = { readonly rounds: readonly Round[] };

/** Input of `FunnelReport.end`. */
type EndInput = { readonly rounds: readonly Round[]; readonly stopped: string };

/**
 * Sends the one `funnel` event of an `improve` job. It holds the rounds finished so far, and sends their funnel at
 * once when the job is cancelled, so a cancelled run reports what finished even when a round never returns.
 * Otherwise `end` sends a `progress` event for each round a step ended early, and then the funnel.
 */
export class FunnelReport {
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
