/** Asking the examiner as second reader to judge one candidate bug inside a traced `judge` span. */
import { Result } from 'effect';
import { type FoundCandidate, judgeCandidate, type JudgeStepOutcome, settleVerdict } from '../../../lead/index.mts';
import { runTraced } from '../../trace/index.mts';
import type { LoopContext } from './loop-context.mts';

/** Input of `judgeLoopCandidate`. */
type JudgeLoopCandidateInput = { readonly candidate: FoundCandidate; readonly context: LoopContext };

/** Asks the examiner as the second reader about the candidate and settles its verdict. */
export async function judgeLoopCandidate({ candidate, context }: JudgeLoopCandidateInput): Promise<Result.Result<JudgeStepOutcome, string>> {
  async function runJudge(): Promise<Result.Result<JudgeStepOutcome, string>> {
    const { lead, ports, state } = context;
    const suite = await context.readSuite();
    const judgment = await judgeCandidate({ candidate, judge: state.models.examiner.judge, suite });
    const settled = await settleVerdict({ candidate, emit: ports.emit, judgment, model: lead.model, read: ports.lead.read, runAgent: lead.runAgent });

    return Result.succeed({ shouldFix: settled.shouldFix });
  }

  return await runTraced({
    attributes: { clause: candidate.clause.id, contract: candidate.contract.name },
    name: 'judge',
    run: runJudge,
  });
}
