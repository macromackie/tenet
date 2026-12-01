/** The judge step of an `improve` round. */
import { Result } from 'effect';
import { type FoundCandidate, type JudgeStepOutcome, judgeCandidate, settleVerdict } from '../../../lead/index.mts';
import type { LoopContext } from './loop-context.mts';

/** Input of `judgeLoopCandidate`. */
type JudgeLoopCandidateInput = { readonly candidate: FoundCandidate; readonly context: LoopContext };

/**
 * Asks the examiner as the second reader about the candidate, with what the fixed suite says on today's code, and
 * settles its verdict: a bug goes on to the fix step, an unclear one raises a question, and an intended one has its
 * observed or derived clause rewritten or dropped, or raises a question for a stated or pack clause.
 */
export async function judgeLoopCandidate({ candidate, context }: JudgeLoopCandidateInput): Promise<Result.Result<JudgeStepOutcome, string>> {
  const { lead, ports, state } = context;
  const suite = await context.readSuite();
  const judgment = await judgeCandidate({ candidate, judge: state.models.examiner.judge, suite });
  const settled = await settleVerdict({ candidate, emit: ports.emit, judgment, model: lead.model, read: ports.lead.read, runAgent: lead.runAgent });

  return Result.succeed({ shouldFix: settled.shouldFix });
}
