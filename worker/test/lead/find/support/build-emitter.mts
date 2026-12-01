/** An event sink for lead tests that keeps what it was sent. */

import type { Emit, Event } from '../../../../protocol/index.mts';

/** A fake `emit` and the events it was sent, in order. */
export type Emitter = { readonly emit: Emit; readonly emitted: readonly Event[] };

/** Builds an `emit` that records every event. */
export function buildEmitter(): Emitter {
  const emitted: Event[] = [];

  function emit(event: Event): void {
    emitted.push(event);
  }

  return { emit, emitted };
}
