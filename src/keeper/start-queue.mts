/** Keeping the agent jobs of one keeper starting in the order the keeper was asked for them. */
import { Deferred, Effect } from 'effect';

/**
 * One job's place in the queue. `awaitTurn` resolves once every earlier job has started its agent job, and
 * `finishTurn` lets the next one start.
 */
export type StartTurn = { readonly awaitTurn: () => Promise<void>; readonly finishTurn: () => void };

/** Nothing waits on an open turn. */
function finishNothing(): void {
  // An open turn has no next job to let go.
}

/** An open turn's wait is over at once. */
async function awaitNothing(): Promise<void> {
  await Effect.runPromise(Effect.void);
}

/** A turn that never waits, for a job outside the queue. */
export const OPEN_TURN = { awaitTurn: awaitNothing, finishTurn: finishNothing } as const satisfies StartTurn;

/** What a finished turn holds. */
const FINISHED = Effect.succeed(true as const);

/** A turn that has already finished, which the first job waits on. */
function makeFinished(): Deferred.Deferred<true> {
  const finished = Deferred.makeUnsafe<true>();

  Deferred.doneUnsafe(finished, FINISHED);

  return finished;
}

/**
 * Hands out turns in call order. The agent runtime numbers identical requests of one conversation in the order they
 * start, and a restarted run and a replay find each job's saved turns by that number. Jobs of one keeper prepare their
 * trees at different speeds, so each job waits for its turn before it starts its agent job, and finishes the turn as
 * soon as it has started it.
 */
export class StartQueue {
  readonly #state: { last: Deferred.Deferred<true> } = { last: makeFinished() };

  /** Takes the next turn. Call it synchronously when the job is asked for. */
  take(): StartTurn {
    const previous = this.#state.last;
    const own = Deferred.makeUnsafe<true>();

    this.#state.last = own;

    function finishTurn(): void {
      Deferred.doneUnsafe(own, FINISHED);
    }

    async function awaitTurn(): Promise<void> {
      const waiting = Deferred.await(previous);

      await Effect.runPromise(waiting);
    }

    return { awaitTurn, finishTurn };
  }
}
