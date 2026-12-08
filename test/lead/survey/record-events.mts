/** An `Emit` that keeps every event, validated as the job protocol validates it. */

import { Result, Schema } from 'effect';
import { Event, type Emit } from 'tenet/protocol';

const encodeEvent = Schema.encodeUnknownResult(Event, { onExcessProperty: 'error' });

/** The recorder: its `emit` port and the events it kept. */
export type EventRecord = { readonly emit: Emit; readonly events: readonly Event[] };

/** Builds a recorder whose `emit` throws on an event the protocol refuses. */
export function recordEvents(): EventRecord {
  const events: Event[] = [];

  function emit(event: Event): void {
    const encoded = encodeEvent(event);

    Result.getOrThrow(encoded);
    events.push(event);
  }

  return { emit, events };
}
