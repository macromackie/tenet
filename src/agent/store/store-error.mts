/** A conversation store that cannot do what a job needs. */
import { Data } from 'effect';

/** A store failure, with a message that says what is wrong. */
export class StoreError extends Data.TaggedError('StoreError')<{ readonly message: string }> {}
