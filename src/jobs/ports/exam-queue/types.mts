/** Types of the job's one queue of clause exams. */
import type { Result } from 'effect';
import type { Clause } from '../../../protocol/index.mts';

/**
 * The run's dollar budget. `isSpent` tells whether it is spent, so no further model request may start. `readSpentUsd`
 * reads what the run has spent so far, and `readLeftUsd` what is left of the budget.
 */
export type Budget = { readonly isSpent: () => boolean; readonly readLeftUsd: () => number; readonly readSpentUsd: () => number };

/** Why a clause exam did not start: the budget left would not cover it, or the job was cancelled. */
export type Refusal = 'budget' | 'cancelled';

/** Input of `AdmitExam`. `run` is the clause's exam, and `isFinished` tells whether the exam it ran has finished. */
export type AdmitExamInput<Value> = { readonly isFinished: (value: Value) => boolean; readonly run: () => Promise<Value> };

/** Runs one clause's exam once the job's budget admits it, or says why it never started. */
type AdmitExam = <Value>(input: AdmitExamInput<Value>) => Promise<Result.Result<Value, Refusal>>;

/** One clause's place in the job's queue of clause exams. */
export type ExamPlace = { readonly admit: AdmitExam; readonly clause: Clause };

/** Input of `ReserveExams`. */
export type ReserveExamsInput = { readonly clauses: readonly Clause[] };

/** Takes a place for each clause, in order, at the end of the job's one queue of clause exams. */
export type ReserveExams = (input: ReserveExamsInput) => readonly ExamPlace[];
