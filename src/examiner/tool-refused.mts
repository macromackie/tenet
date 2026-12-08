/** The error a tool of the examiner throws, which the agent runtime returns to the model as a tool error, and its builder for a list of problems. */

import { Data } from 'effect';

/** A tool call the examiner refused. The message tells the model what to do instead. */
export class ToolRefused extends Data.TaggedError('ToolRefused')<{ readonly message: string }> {}

/** Input of `buildRejection`. `problems` is not empty. */
type BuildRejectionInput = { readonly problems: readonly string[]; readonly tool: string };

/** Builds the error that refuses a submission, naming every problem so the model can fix them all in one try. */
export function buildRejection({ problems, tool }: BuildRejectionInput): ToolRefused {
  const lines = problems.map((problem) => `- ${problem}`);
  const listed = lines.join('\n');

  return new ToolRefused({ message: `the submission was not accepted; fix every problem below and call ${tool} again:\n${listed}` });
}
