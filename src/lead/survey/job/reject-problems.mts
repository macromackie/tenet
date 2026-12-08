/** Rejects a submission that has problems, naming each one. */

import { SubmissionRejected } from './submission-rejected.mts';

/** Input of `rejectProblems`. */
type RejectProblemsInput = { readonly problems: readonly string[] };

const HEADING = 'fix these and call submit again:';

/** Throws `SubmissionRejected` listing every problem on its own line, or returns when there is none. */
export function rejectProblems({ problems }: RejectProblemsInput): void {
  if (problems.length > 0) {
    const lines = problems.map((problem) => `- ${problem}`);
    const message = [HEADING, ...lines].join('\n');

    throw new SubmissionRejected({ message });
  }
}
