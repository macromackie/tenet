import { Option } from 'effect';
import type { Candidate, SuiteReport } from '../../protocol/index.mts';
import type { FoundCandidate, Judge, Judgment } from './types.mts';

/** Input of `judgeCandidate`. `suite` is what the fixed suite says on today's code, none when there is no suite. */
type JudgeCandidateInput = { readonly candidate: FoundCandidate; readonly judge: Judge; readonly suite: Option.Option<SuiteReport> };

type ConvertCandidateInput = { readonly candidate: FoundCandidate; readonly suite: Option.Option<SuiteReport> };

/** The candidate in the second reader's shape: the same fields, without `source` and `input`. */
function convertCandidate({ candidate, suite }: ConvertCandidateInput): Candidate {
  const { clause, contract, failures, findings } = candidate;

  if (Option.isNone(suite)) {
    return { clause, contract, failures, findings };
  }

  return { clause, contract, failures, findings, suite: suite.value };
}

/** Asks the second reader about one candidate. A failed reading is `unclear`, with the failure as the reason. */
export async function judgeCandidate({ candidate, judge, suite }: JudgeCandidateInput): Promise<Judgment> {
  const examined = convertCandidate({ candidate, suite });
  const reading = await judge({ candidate: examined });

  if ('kind' in reading) {
    return { reason: `the second reader did not finish: ${reading.kind}: ${reading.message}`, verdict: 'unclear' };
  }

  return { reason: reading.why, verdict: reading.verdict };
}
