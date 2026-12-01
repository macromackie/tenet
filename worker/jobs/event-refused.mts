/** The error `emit` throws for an event it will not write. */
import { Data } from 'effect';

/** An event that is invalid, or a `done` event that a handler tried to emit itself. */
export class EventRefused extends Data.TaggedError('EventRefused')<{ readonly message: string }> {}
