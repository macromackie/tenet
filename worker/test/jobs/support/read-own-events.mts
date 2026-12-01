/** The events a job emitted about one clause. */
import type { Event } from '../../../protocol/index.mts';

/** A `clause` event. */
type ClauseEvent = Extract<Event, { readonly event: 'clause' }>;

/** A `receipt` event. */
type ReceiptEvent = Extract<Event, { readonly event: 'receipt' }>;

/** Input of `readOwnEvents`. */
export type ReadOwnEventsInput = { readonly events: readonly Event[]; readonly id: string };

/** The `clause` and `receipt` events of one clause, in order. */
export type OwnEvents = { readonly clauses: readonly ClauseEvent[]; readonly receipts: readonly ReceiptEvent[] };

/** Sorts out the `clause` and `receipt` events of one clause. */
export function readOwnEvents({ events, id }: ReadOwnEventsInput): OwnEvents {
  const clauses: ClauseEvent[] = [];
  const receipts: ReceiptEvent[] = [];

  for (const event of events) {
    if (event.event === 'clause' && event.clause === id) {
      clauses.push(event);
    }

    if (event.event === 'receipt' && event.clause === id) {
      receipts.push(event);
    }
  }

  return { clauses, receipts };
}
