/** Examining the clauses of one contract at the same time, each once the job's queue of clause exams admits it. */
import { Effect, Option, Result } from 'effect';
import type { Contract, GateFeedback } from '../../protocol/index.mts';
import type { ExamPlace, Ports } from '../ports/index.mts';
import { buildCutEvent } from './build-cut-event.mts';
import { type ClauseExam, runClauseExam } from './run-clause-exam.mts';

/**
 * Input of `runExamsTogether`. `places` are the clauses to examine with their places in the job's queue. `contract`
 * carries the receipt the exams start from. `existingPaths` are the check files on disk before the contract's exams
 * started, which no exam removes. `feedback` is what failed before the exam, and `listedFirst` the clause ids that sit
 * the exam on their listed checks before any sharpen.
 */
type RunExamsTogetherInput = {
  readonly contract: Contract;
  readonly existingPaths: ReadonlySet<string>;
  readonly feedback: readonly GateFeedback[];
  readonly listedFirst: readonly string[];
  readonly places: readonly ExamPlace[];
  readonly ports: Ports;
  readonly shouldSharpen: boolean;
};

/** Input of `runOneExam`: one clause and its place. */
type RunOneExamInput = ExamPlace;

/** Nothing is reported of a clause that a cancel kept from starting. */
const NOT_STARTED = { cut: Option.none(), events: [] } as const satisfies ClauseExam;

/**
 * Examines the clauses at the same time and returns their exams in the order of `places`, whatever order they end in.
 * Each clause starts once its place's turn comes and the budget admits it. Their model conversations overlap under the
 * one concurrency limit, and their checks still run one after another in the contract's lane. An exam that the budget
 * cut short, or that ran while the job was cancelled, has not finished. A clause the budget kept from starting is
 * reported `unverified` with reason `budget`, and one a cancel kept from starting is not reported.
 */
export async function runExamsTogether({ contract, existingPaths, feedback, listedFirst, places, ports, shouldSharpen }: RunExamsTogetherInput): Promise<readonly ClauseExam[]> {
  function isFinished(exam: ClauseExam): boolean {
    return !ports.signal.aborted && !Option.contains(exam.cut, 'budget');
  }

  async function runOneExam({ admit, clause }: RunOneExamInput): Promise<ClauseExam> {
    const isListedFirst = listedFirst.includes(clause.id);

    async function run(): Promise<ClauseExam> {
      const gate = ports.buildGate({ clause: clause.id, contract });

      return await runClauseExam({ existingPaths, feedback, isListedFirst, shouldSharpen, work: { clause, contract, gate, ports } });
    }

    const admitted = await admit({ isFinished, run });

    return Result.getOrElse(admitted, (refusal): ClauseExam => {
      if (refusal === 'cancelled') {
        return NOT_STARTED;
      }

      return { cut: Option.some(refusal), events: [buildCutEvent({ clause: clause.id, contract: contract.name, reason: refusal })] };
    });
  }

  const examining = Effect.forEach(places, (place) => Effect.promise(async () => await runOneExam(place)), { concurrency: places.length });

  return await Effect.runPromise(examining);
}
