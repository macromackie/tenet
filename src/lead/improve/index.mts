/** `tenet improve`: rank pieces weakest first, run one round on each, and report the funnel. */
export { runImprovement, type OnRoundInput } from './run-improvement.mts';
export { sumFunnel } from './sum-funnel.mts';
export { rankPieces } from './rank-pieces.mts';
export type { FindCandidatesInput, GradeClausesInput, ImproveReport, ImproveSteps, JudgeCandidateInput, JudgeStepOutcome, LoopPiece, PatchBugsInput, Round, UpdateClausesInput, WriteContractInput } from './types.mts';
