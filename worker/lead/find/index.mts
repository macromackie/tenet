/** Finding candidate bugs on today's code, asking the second reader, and settling its verdict. */
export { collectCandidates } from './collect-candidates.mts';
export { describeCandidate } from './describe-candidate.mts';
export { judgeCandidate } from './judge-candidate.mts';
export { mergeCandidates } from './merge-candidates.mts';
export { protectStatedClause } from './protect-stated-clause.mts';
export { rewriteClause, type Rewrite } from './rewrite-clause.mts';
export { REWRITE_INSTRUCTIONS } from './rewrite-prompt.mts';
export { buildSubmitTool, decodeSubmission } from './submit/index.mts';
export { settleVerdict } from './settle-verdict.mts';
export { splitReportedFailures } from './split-reported-failures.mts';
export { trimOutput } from './trim-output.mts';
export type { FoundCandidate, Judge, Judgment } from './types.mts';
