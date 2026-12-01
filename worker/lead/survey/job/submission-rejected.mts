/** The error a submit tool throws, so the model reads why and submits again. */
import { Data } from 'effect';

/** A submission the lead refuses. `message` says what to change, in words the model can act on. */
export class SubmissionRejected extends Data.TaggedError('SubmissionRejected')<{ readonly message: string }> {}
