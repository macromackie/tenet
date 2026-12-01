import { Data } from 'effect';

/** A read the shadow writer may not make. `message` says why, and the runtime returns it to the model. */
export class ReadRefused extends Data.TaggedError('ReadRefused')<{ readonly message: string }> {}
