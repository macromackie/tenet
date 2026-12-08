/** Types of the examiner: its ports, its inputs and its results. */

import type { Candidate, Case, Clause, Contract, RunAgent, Settings, Tool } from '../protocol/index.mts';

/** How one case relates to the project: its edits apply and change something, apply and change nothing, or no longer apply. */
export type CaseStatus = 'applies' | 'stale' | 'unchanged';

/** Input of the port that inspects one case. */
export type InspectCaseInput = { readonly case: Case };

/** Says whether a case's edits apply to the project today, and whether they change any file. */
export type InspectCase = (input: InspectCaseInput) => Promise<CaseStatus>;

/**
 * Input of `writeCases`. `read` is the project's read tool, whose arguments name a path relative to the project root.
 * The examiner model is `settings.models.examiner`.
 */
export type WriteCasesInput = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly inspectCase: InspectCase;
  readonly read: Tool;
  readonly runAgent: RunAgent;
  readonly settings: Settings;
};

/** Input of `judgeCandidate`. `read` is the project's read tool. The examiner model is `settings.models.examiner`. */
export type JudgeCandidateInput = {
  readonly candidate: Candidate;
  readonly read: Tool;
  readonly runAgent: RunAgent;
  readonly settings: Settings;
};
