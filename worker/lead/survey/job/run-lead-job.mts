/** Runs one lead job: one agent job that ends when the model submits something the lead accepts. */

import { Option } from 'effect';
import type { AgentInput, Tool } from '../../../protocol/index.mts';
import { SubmitTool, type SubmitToolInput } from './submit-tool.mts';
import type { LeadJobOutcome, LeadPorts } from './types.mts';

/** The conversation every lead job forks from. */
const LEAD_CONVERSATION = 'lead';

/**
 * Input of `runLeadJob`: the submit tool, and the instructions and message of the job.
 */
type RunLeadJobInput<Value> = SubmitToolInput<Value> & {
  readonly instructions: string;
  readonly job: string;
  readonly message: string;
  readonly ports: LeadPorts;
};

type BuildAgentInputInput = Pick<RunLeadJobInput<unknown>, 'instructions' | 'job' | 'message' | 'ports'> & {
  readonly submit: Tool;
};

function buildAgentInput({ instructions, job, message, ports, submit }: BuildAgentInputInput): AgentInput {
  return {
    conversation: LEAD_CONVERSATION,
    fork: true,
    instructions,
    job,
    message,
    model: ports.model,
    role: 'lead',
    submit,
    tools: ports.tools,
  };
}

/**
 * Runs the job and returns the last submission `accept` returned, or the agent failure. A job that an earlier process
 * of the same run finished returns its saved submission without calling the tool, so that submission is accepted
 * again here.
 */
export async function runLeadJob<Value>(input: RunLeadJobInput<Value>): Promise<LeadJobOutcome<Value>> {
  const submitTool = new SubmitTool(input);
  const agent = buildAgentInput({ ...input, submit: submitTool.tool });
  const outcome = await input.ports.runAgent(agent);

  if ('failed' in outcome) {
    return { costUsd: outcome.costUsd, failed: outcome.failed };
  }

  const last = submitTool.readLast();
  const accepted = Option.getOrElse(last, () => input.accept({ value: outcome.submitted }));

  return { accepted, costUsd: outcome.costUsd };
}
