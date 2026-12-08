/** Types of finding and judging candidate bugs, and the second reader's port. */

import type { Option } from 'effect';
import type { AgentFailure, Candidate, Clause, Contract, Event, Failure, Finding, SecondReading, Verdict } from '../../protocol/index.mts';

/** Where a candidate came from: a failing listed check, a keeper's reading, or shadow rewrites that disagree with the code. */
type CandidateSource = 'check' | 'reading' | 'shadow';

/**
 * A clause that is violated on today's code. `input` is the failing input when one is known. Without `source` and
 * `input` it is exactly the second reader's candidate, so it converts without loss. A shadow candidate is carried
 * as a check: the compare harness's argv, and the disagreeing input with each version's output. A clause that more
 * than one source names carries the failure of each.
 */
export type FoundCandidate = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly failures: readonly Failure[];
  readonly findings: readonly Finding[];
  readonly input: Option.Option<string>;
  readonly source: CandidateSource;
};

/** Input of the second reader's port. */
type JudgeInput = { readonly candidate: Candidate };

/** The second reader. The examiner folder supplies it. */
export type Judge = (input: JudgeInput) => Promise<AgentFailure | SecondReading>;

/** The verdict the lead acts on. A failed second reading is `unclear`, with the failure as the reason. */
export type Judgment = { readonly reason: string; readonly verdict: Verdict };

/** What a verdict turns into: the events it emitted, whether the candidate goes on to the fix loop, and what it cost. */
export type Settlement = { readonly costUsd: number; readonly events: readonly Event[]; readonly shouldFix: boolean };
