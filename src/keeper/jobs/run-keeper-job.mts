/** Runs one keeper job as one forked agent job of the keeper's conversation. */
import type { AgentOutcome, Tool } from '../../protocol/index.mts';
import { buildBrief } from '../build-brief.mts';
import type { KeeperContext } from './types.mts';

/** Input of `runKeeperJob`. */
type RunKeeperJobInput = {
  readonly context: KeeperContext;
  readonly job: 'answer' | 'check' | 'maintain' | 'sharpen';
  readonly message: string;
  readonly submit: Tool;
  readonly tools: readonly Tool[];
};

/**
 * Runs the job in a fork, so parallel jobs of one keeper never mix and the base keeps only the brief. The agent job
 * starts in the job's turn, and the turn finishes as soon as it has started, so its runtime numbers it in call order.
 */
export async function runKeeperJob({ context, job, message, submit, tools }: RunKeeperJobInput): Promise<AgentOutcome> {
  const names = tools.map((tool) => tool.name);
  const instructions = buildBrief({ contract: context.contract, tools: names });
  const conversation = `keepers/${context.contract.name}`;

  await context.turn.awaitTurn();

  const started = context.runAgent({ conversation, fork: true, instructions, job, message, model: context.model, role: 'keeper', submit, tools });

  context.turn.finishTurn();

  return await started;
}
