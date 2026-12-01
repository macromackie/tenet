/** Checking a worker run against the protocol and reading its `done` event. */
import { strict as assert } from 'node:assert';
import { Option, Result, Schema } from 'effect';
import { type DoneEvent, Event } from '../../protocol/index.mts';
import type { WorkerRun } from './run-worker-process.mts';

const decodeEvent = Schema.decodeUnknownResult(Event, { onExcessProperty: 'error' });

/** Input of `readDone`. */
type ReadDoneInput = { readonly run: WorkerRun };

/** A checked run: every event it wrote, and its one `done` event. */
export type CheckedRun = { readonly done: DoneEvent; readonly events: readonly Event[] };

/**
 * Asserts that every output line is a valid event, that exactly one `done` event was written and was last, and that
 * the worker exited 0. Returns the events and the `done` event.
 */
export function readDone({ run }: ReadDoneInput): CheckedRun {
  const events = run.lines.map((line): Event => {
    const value: unknown = JSON.parse(line);
    const decoded = decodeEvent(value);

    return Result.getOrThrow(decoded);
  });

  const dones = events.filter((event) => event.event === 'done');
  const last = events.at(-1);
  const exitedZero = Option.some(0);

  assert.equal(dones.length, 1, run.stderr);
  assert.ok(last?.event === 'done');
  assert.deepEqual(run.code, exitedZero, run.stderr);

  return { done: last, events };
}
