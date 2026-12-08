import { Data } from 'effect';

/** Why an empty `governs` list is refused. */
export const NO_GLOB = '`governs` names no glob';

/** A glob that the engine refuses. `message` names the glob and says why, in one sentence. */
export class GlobError extends Data.TaggedError('GlobError')<{ readonly message: string }> {}
