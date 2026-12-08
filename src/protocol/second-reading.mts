/** The second reader's shapes: a reported violation of one clause, and its verdict on it. */

import type { Clause, Finding } from './clause/index.mts';
import type { Contract } from './contract/index.mts';

/** What reported the violation: a listed check that failed, or the keeper's reading. */
export type Failure =
  | { readonly by: 'check'; readonly output: string; readonly run: readonly string[] }
  | { readonly by: 'reading'; readonly why: string };

/** How the project's fixed suite ended on the code of the candidate. */
export type SuiteReport = { readonly hasPassed: boolean; readonly output: string };

/**
 * A reported violation of one clause, with every failure that reported it. `suite` is present only when a fixed suite
 * is configured.
 */
export type Candidate = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly failures: readonly Failure[];
  readonly findings: readonly Finding[];
  readonly suite?: SuiteReport;
};

/** The second reader's verdict on one candidate. */
export type Verdict = 'bug' | 'intended' | 'unclear';

/** The second reading of one candidate: its verdict and the evidence that decided it. */
export type SecondReading = { readonly verdict: Verdict; readonly why: string };
