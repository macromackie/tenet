/** Types of `tenet improve`: pieces, the step ports of one round, and the funnel. */

import type { Option, Result } from 'effect';
import type { Contract, RunAgent } from '../../protocol/index.mts';
import type { FoundCandidate } from '../find/index.mts';
import type { FixReport, FixTarget } from '../fix/index.mts';

/**
 * One piece of code: a file, its size in bytes, and the contract that governs it, none when no contract does. The
 * contract's receipt says how its clauses are settled. The CLI counts an entry that is not current as `none`.
 */
export type LoopPiece = { readonly contract: Option.Option<Contract>; readonly path: string; readonly size: number };

/** The ranked pieces, weakest first, and what the ranking job cost. */
export type RankedPieces = { readonly costUsd: number; readonly pieces: readonly LoopPiece[] };

/** Input of the draft step, `writeContract`. */
export type WriteContractInput = { readonly piece: LoopPiece };

/** Input of the examine step, `gradeClauses`. */
export type GradeClausesInput = { readonly contract: Contract };

/** Input of the sharpen step, `updateClauses`. */
export type UpdateClausesInput = { readonly contract: Contract };

/** Input of the find step, `findCandidates`. `clauses` are the ids of the clauses that passed their exam. */
export type FindCandidatesInput = { readonly clauses: readonly string[]; readonly contract: Contract };

/** Input of the judge step, `judgeCandidate`. */
export type JudgeCandidateInput = { readonly candidate: FoundCandidate };

/** What the judge step settled: `shouldFix` is true when the candidate is a confirmed bug. */
export type JudgeStepOutcome = { readonly shouldFix: boolean };

/** Input of the fix step, `patchBugs`. */
export type PatchBugsInput = { readonly targets: readonly FixTarget[] };

/**
 * The steps of one round, each an injected port. A step returns its value or why it failed. A step may also throw,
 * and a throw counts as a failure. The jobs folder supplies them from the keeper, the examiner and this folder.
 */
export type ImproveSteps = {
  /** The find step: finds candidate bugs with the clauses that passed. */
  readonly findCandidates: (input: FindCandidatesInput) => Promise<Result.Result<readonly FoundCandidate[], string>>;
  /** The examine step: examines the contract and returns the ids of the clauses that passed. */
  readonly gradeClauses: (input: GradeClausesInput) => Promise<Result.Result<readonly string[], string>>;
  /** The judge step: asks the second reader about one candidate and settles its verdict. */
  readonly judgeCandidate: (input: JudgeCandidateInput) => Promise<Result.Result<JudgeStepOutcome, string>>;
  /** The fix step: fixes the confirmed bugs. */
  readonly patchBugs: (input: PatchBugsInput) => Promise<Result.Result<FixReport, string>>;
  /** The sharpen step: sharpens the contract's clauses. */
  readonly updateClauses: (input: UpdateClausesInput) => Promise<Result.Result<Contract, string>>;
  /** The draft step: drafts the piece's contract, or maintains the one that governs it. */
  readonly writeContract: (input: WriteContractInput) => Promise<Result.Result<Contract, string>>;
};

/** The name of a step of one round, as the spec names it. */
export type StepName = 'draft' | 'examine' | 'find' | 'fix' | 'judge' | 'sharpen';

/** A step that failed, and why. */
export type StepFailure = { readonly reason: string; readonly step: StepName };

/** What one round counted. */
export type Tally = {
  readonly bugsConfirmed: number;
  readonly candidates: number;
  readonly clausesPassed: number;
  readonly fixesKept: number;
};

/** One round on one piece: what it counted, and the step that ended it early, none when it ran to the end. */
export type Round = { readonly failure: Option.Option<StepFailure>; readonly path: string; readonly tally: Tally };

/** What the run reports. */
export type Funnel = Tally & { readonly piecesVisited: number };

/** Says whether budget is left for another round. The jobs folder supplies it from the run's spend. */
export type HasBudget = () => boolean;

/** Why the run stopped: every piece was visited, the budget was spent, or the run was cancelled. */
export type StopReason = 'budget' | 'cancelled' | 'done';

/** What the run did: its funnel, its rounds in order, why it stopped, and what the ranking job cost. */
export type ImproveReport = {
  readonly costUsd: number;
  readonly funnel: Funnel;
  readonly rounds: readonly Round[];
  readonly stopped: StopReason;
};

/** What ranking needs: the lead model and the agent port. */
export type RankContext = { readonly model: string; readonly runAgent: RunAgent };
