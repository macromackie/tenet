import { once } from 'node:events';
import { Effect, Result } from 'effect';
import { settle } from '../settle.mts';

/** The signals that stop the worker and that it can still clean up after. A kill is left to the next run's sweep. */
const SIGNALS = ['SIGHUP', 'SIGINT', 'SIGTERM'] as const satisfies readonly NodeJS.Signals[];

/** How many owners clean up at once. Every owner runs at once in practice: a worker has a few. */
const CLEAN_UP_CONCURRENCY = 8;

/** What one owner does before the worker ends on a signal. */
type CleanUp = () => Promise<void>;

/** Input of `guardSignals`: what to do before the process ends on a signal. */
type GuardSignalsInput = Readonly<{ cleanUp: CleanUp }>;

/** `attach` adds the clean-up to the worker's guard and `detach` takes it out. */
type SignalGuard = Readonly<{ attach: () => void; detach: () => void }>;

/** The worker's one guard: it adds and removes the clean-ups of the owners that hold something to clean up. */
type WorkerGuard = Readonly<{ add: (cleanUp: CleanUp) => void; remove: (cleanUp: CleanUp) => void }>;

/** Input of `awaitSignal`: the signal to wait for, and the abort that stops the wait. */
type AwaitSignalInput = Readonly<{ name: NodeJS.Signals; watching: AbortController }>;

/**
 * Create the worker's one guard. Its listeners are there while it holds a clean-up. On a signal that stops the worker,
 * they remove themselves, every clean-up runs, and the signal is raised again once, so the process ends as it would
 * have without them.
 */
function createWorkerGuard(): WorkerGuard {
  const cleanUps = new Set<CleanUp>();
  let listening = new AbortController();

  async function awaitSignal({ name, watching }: AwaitSignalInput): Promise<void> {
    async function waitOnce(): Promise<void> {
      await once(process, name, { signal: watching.signal });
    }

    const received = await settle({ run: waitOnce });

    if (Result.isFailure(received)) {
      return;
    }

    watching.abort();

    const cleaning = Effect.forEach([...cleanUps], (cleanUp) => Effect.promise(async () => await settle({ run: cleanUp })), {
      concurrency: CLEAN_UP_CONCURRENCY,
      discard: true,
    });

    await Effect.runPromise(cleaning);
    process.kill(process.pid, name);
  }

  function add(cleanUp: CleanUp): void {
    if (cleanUps.size === 0) {
      listening = new AbortController();

      for (const name of SIGNALS) {
        void awaitSignal({ name, watching: listening });
      }
    }

    cleanUps.add(cleanUp);
  }

  function remove(cleanUp: CleanUp): void {
    cleanUps.delete(cleanUp);

    if (cleanUps.size === 0) {
      listening.abort();
    }
  }

  return { add, remove };
}

const workerGuard = createWorkerGuard();

/**
 * A clean-up on the worker's one signal guard, which `attach` adds and `detach` removes. However many owners attach,
 * the signal is raised again once, after all their clean-ups ran.
 */
export function guardSignals({ cleanUp }: GuardSignalsInput): SignalGuard {
  function attach(): void {
    workerGuard.add(cleanUp);
  }

  function detach(): void {
    workerGuard.remove(cleanUp);
  }

  return { attach, detach };
}
