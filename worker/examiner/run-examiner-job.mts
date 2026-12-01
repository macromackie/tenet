/** Runs one examiner job on one clause of one contract. */

import type { AgentFailure, Clause, Contract, RunAgent, Settings, Tool } from '../protocol/index.mts';
import { buildContractLines } from './build-contract-lines.mts';
import { ExaminerRefused } from './examiner-refused.mts';

/** The role every examiner job runs as. */
const ROLE = 'examiner';

type RefuseSelfGradingInput = { readonly settings: Settings };

/** Throws when the examiner model is the keeper's model, since a keeper must never grade itself. */
function refuseSelfGrading({ settings }: RefuseSelfGradingInput): void {
  const { examiner, keeper } = settings.models;

  if (examiner === keeper) {
    const message = `the examiner model ${JSON.stringify(examiner)} is also the keeper's model, and a keeper never grades itself`;

    throw new ExaminerRefused({ message });
  }
}

/** Input of the function that turns a job's submission into its result. */
export type ReadSubmittedInput = { readonly submitted: unknown };

/**
 * Input of `runExaminerJob`. `lines` follow the clause in the message, and `task` ends it. `readSubmitted` turns
 * the submitted arguments, which `submit` has accepted, into the job's result.
 */
type RunExaminerJobInput<Result> = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly instructions: string;
  readonly job: string;
  readonly lines: readonly string[];
  readonly readSubmitted: (input: ReadSubmittedInput) => Result;
  readonly runAgent: RunAgent;
  readonly settings: Settings;
  readonly submit: Tool;
  readonly task: string;
  readonly tools: readonly Tool[];
};

/**
 * Runs one job as the examiner, with the examiner model, on a fork of the contract's examiner conversation, so no
 * job sees another's turns. The message shows the clause and its contract, then `lines`, then the task. An examiner
 * that is the keeper is refused before any model is called. A job that ends without a submission returns its failure.
 */
export async function runExaminerJob<Result>(input: RunExaminerJobInput<Result>): Promise<AgentFailure | Result> {
  const { clause, contract, instructions, job, lines, readSubmitted, runAgent, settings, submit, task, tools } = input;

  refuseSelfGrading({ settings });

  const contractLines = buildContractLines({ clause, contract });
  const ask = `${task} Submit it with ${submit.name}.`;
  const message = [...contractLines, '', ...lines, '', ask].join('\n');

  const outcome = await runAgent({
    conversation: `examiner/${contract.name}`,
    fork: true,
    instructions,
    job,
    message,
    model: settings.models.examiner,
    role: ROLE,
    submit,
    tools,
  });

  if ('failed' in outcome) {
    return outcome.failed;
  }

  return readSubmitted({ submitted: outcome.submitted });
}
