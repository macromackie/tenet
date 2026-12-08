/** Checking an in-process job run's events against the protocol and reading its `done` event. */
import { strict as assert } from 'node:assert';
import { Result, Schema } from 'effect';
import { type DoneEvent, Event } from 'tenet/protocol';

const decodeEvent = Schema.decodeUnknownResult(Event, { onExcessProperty: 'error' });

/** Input of `readDone`. */
type ReadDoneInput = { readonly events: readonly Event[] };

/** A checked run: every event it emitted, and its one `done` event. */
export type CheckedRun = { readonly done: DoneEvent; readonly events: readonly Event[] };

/**
 * Asserts that every emitted event matches the protocol schema and that exactly one `done` event was emitted last.
 * Returns the decoded events and the `done` event.
 */
export function readDone({ events: emitted }: ReadDoneInput): CheckedRun {
  const events = emitted.map((item): Event => {
    const cloned: unknown = structuredClone(item);
    const decoded = decodeEvent(cloned);

    return Result.getOrThrow(decoded);
  });

  const dones = events.filter((event) => event.event === 'done');
  const last = events.at(-1);

  assert.equal(dones.length, 1);
  assert.ok(last?.event === 'done');

  return { done: last, events };
}
