import { Data } from 'effect';

/** A submission that does not match its schema. The agent runtime returns `message` to the model as a tool error. */
export class SubmissionRefused extends Data.TaggedError('SubmissionRefused')<{ readonly message: string }> {}
