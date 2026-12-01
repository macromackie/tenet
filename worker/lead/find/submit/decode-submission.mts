import { Result, Schema } from 'effect';
import type { AgentOutcome } from '../../../protocol/index.mts';

/** Input of `decodeSubmission`. */
type DecodeSubmissionInput<Value> = {
  readonly outcome: AgentOutcome;
  readonly schema: Schema.Codec<Value, unknown>;
};

/**
 * Turns an agent job's outcome into its typed submission, or a sentence that says why there is none. A failed job
 * and a submission that does not match the schema, excess properties included, are both failures.
 */
export function decodeSubmission<Value>({ outcome, schema }: DecodeSubmissionInput<Value>): Result.Result<Value, string> {
  if ('failed' in outcome) {
    return Result.fail(`${outcome.failed.kind}: ${outcome.failed.message}`);
  }

  const decode = Schema.decodeUnknownResult(schema, { onExcessProperty: 'error' });
  const decoded = decode(outcome.submitted);

  return Result.mapError(decoded, (issue) => `the submission does not match its schema: ${issue.message}`);
}
