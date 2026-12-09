/** A fake keeper reading that takes time, records when each reading started and ended, and honors its signal. */

import { performance } from 'node:perf_hooks';
import { Effect } from 'effect';
import type { Read, ReadInput } from 'tenet/gate';
import type { Decision, State } from 'tenet/protocol';
import type { ReadingScript } from './build-fake-read.mts';
import { readCaseName } from './read-case-name.mts';

/** One reading: its case, when it started and ended, and whether its signal had aborted when it ended. */
export type TimedReading = { readonly caseName: string; readonly endedAt: number; readonly isAborted: boolean; readonly startedAt: number };

/**
 * Input of `buildTimedRead`. `delays` gives each case's reading time in milliseconds, one per reading in the order they
 * are asked. A case in `hangingCases` never answers until its signal aborts.
 */
type BuildTimedReadInput = {
  readonly answers: ReadingScript;
  readonly delays: ReadonlyMap<string, readonly number[]>;
  readonly hangingCases?: ReadonlySet<string>;
};

/** The fake reading and every reading it has finished so far. */
type TimedRead = { readonly read: Read; readonly readings: readonly TimedReading[] };

/** Input of `waitForAbort`. */
type WaitForAbortInput = { readonly signal: AbortSignal };

/** An effect that completes as soon as the signal aborts, removing its listener if interrupted first. */
function waitForAbort({ signal }: WaitForAbortInput): Effect.Effect<true> {
  return Effect.callback<true>((resume) => {
    const done = Effect.succeed(true as const);

    if (signal.aborted) {
      resume(done);

      return;
    }

    const cleanup = new AbortController();

    signal.addEventListener(
      'abort',
      () => {
        resume(done);
      },
      { once: true, signal: cleanup.signal },
    );

    return Effect.sync(() => {
      cleanup.abort();
    });
  });
}

/** Input of `waitReading`. */
type WaitReadingInput = { readonly asked: number; readonly caseName: string; readonly signal: AbortSignal } & Omit<BuildTimedReadInput, 'answers'>;

/** Waits as long as one reading takes: its delay or signal abort, or until its signal aborts for a hanging case. */
async function waitReading({ asked, caseName, delays, hangingCases = new Set(), signal }: WaitReadingInput): Promise<void> {
  const aborted = waitForAbort({ signal });

  if (hangingCases.has(caseName)) {
    await Effect.runPromise(aborted);

    return;
  }

  const delay = delays.get(caseName)?.at(asked) ?? 0;
  const pause = Effect.sleep(delay);
  const waiting = Effect.race(pause, aborted);

  await Effect.runPromise(waiting);
}

/** Input of `readState`. */
type ReadStateInput = { readonly answers: ReadingScript; readonly asked: number; readonly caseName: string; readonly signal: AbortSignal };

/** The scripted answer, or `unverified` for a reading whose signal aborted. */
function readState({ answers, asked, caseName, signal }: ReadStateInput): State {
  if (signal.aborted) {
    return 'unverified';
  }

  return answers.get(caseName)?.at(asked) ?? 'unverified';
}

/** Builds a `Read` that answers each case from the script after its delay, and records every reading. */
export function buildTimedRead(input: BuildTimedReadInput): TimedRead {
  const readings: TimedReading[] = [];
  const askedCounts = new Map<string, number>();

  async function read({ clauses, signal, tree }: ReadInput): Promise<readonly Decision[]> {
    const caseName = readCaseName({ tree });
    const asked = askedCounts.get(caseName) ?? 0;
    const startedAt = performance.now();

    askedCounts.set(caseName, asked + 1);
    await waitReading({ ...input, asked, caseName, signal });

    const state = readState({ ...input, asked, caseName, signal });

    const endedAt = performance.now();

    readings.push({ caseName, endedAt, isAborted: signal.aborted, startedAt });

    return clauses.map((clause) => ({ clause, findings: [], state, why: 'scripted' }));
  }

  return { read, readings };
}
