/**
 * The lead: sorting code into pieces, drafting one contract per piece, placing a required clause, the two fixed
 * contracts, finding bugs, shadow versions, fixing, and the improve loop.
 */

export { composeContract, composeContracts } from './draft/index.mts';
export type { ComposeContractInput, Composed, ComposeOutcome, DraftPiece } from './draft/index.mts';
export { renderClause } from './draft/index.mts';
export { buildFixedContracts } from './fixed/index.mts';
export type { BuildFixedContractsInput, FixedContracts, SurfaceReport } from './fixed/index.mts';
export { placeClause } from './place/index.mts';
export type { PlaceClauseInput, Placed, PlaceSubmission, ScopeNote } from './place/index.mts';
export { sortPieces } from './survey/index.mts';
export type { ContractHome, Exemption, KindPiece, LeadPorts, Piece, PieceImport, Sorted, SortPiecesInput } from './survey/index.mts';
export { collectCandidates, type FoundCandidate, type Judge, judgeCandidate, type Judgment, mergeCandidates, protectStatedClause, settleVerdict, splitReportedFailures } from './find/index.mts';
export { type FixContext, type FixReport, type FixTarget, fixTargets, MAX_PATCH_ATTEMPTS, type ReadKeeperInput, type RunFixedSuite, type RunFixedSuiteInput, type SuiteRun } from './fix/index.mts';
export { type FindCandidatesInput, type GradeClausesInput, runImprovement, type ImproveReport, type ImproveSteps, type JudgeCandidateInput, type JudgeStepOutcome, type LoopPiece, type OnRoundInput, type PatchBugsInput, rankPieces, type Round, sumFunnel, type UpdateClausesInput, type WriteContractInput } from './improve/index.mts';
export { compareShadows, findShadowCandidates, readShadowPiece, type ShadowComparison, type ShadowPiece, type ShadowVersion, SignatureScan, writeShadows } from './shadow/index.mts';
