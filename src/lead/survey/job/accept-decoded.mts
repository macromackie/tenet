/** Turns a schema decode of a submission into its value, or a rejection the model reads. */

import { Result } from 'effect';
import { SubmissionRejected } from './submission-rejected.mts';

/** Input of `acceptDecoded`. */
type AcceptDecodedInput<Value> = { readonly decoded: Result.Result<Value, { readonly message: string }> };

/** Returns the decoded value, or throws `SubmissionRejected` with what does not match the schema. */
export function acceptDecoded<Value>({ decoded }: AcceptDecodedInput<Value>): Value {
  if (Result.isFailure(decoded)) {
    throw new SubmissionRejected({ message: `the submission does not match the tool's schema: ${decoded.failure.message}` });
  }

  return decoded.success;
}
