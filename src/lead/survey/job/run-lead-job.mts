/** Runs one lead job: one agent job that ends when the model submits something the lead accepts. */

import { Option } from 'effect';
import type { AgentInput, Tool } from '../../../protocol/index.mts';
import type { LeadJobOutcome, LeadPorts } from './types.mts';

/** Input of the function that checks a submission. */
export type AcceptInput = { readonly value: unknown };

type SubmitToolInput<Value> = {
  readonly accept: (input: AcceptInput) => Value;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
};

/**
 * Input of `runLeadJob`: the submit tool, and the instructions and message of the job.
 */
type RunLeadJobInput<Value> = SubmitToolInput<Value> & {
  readonly instructions: string;
  readonly job: string;
  readonly maxRequests?: number;
  readonly message: string;
  readonly ports: LeadPorts;
};

type BuildAgentInputInput = Pick<RunLeadJobInput<unknown>, 'instructions' | 'job' | 'maxRequests' | 'message' | 'ports'> & {
  readonly submit: Tool;
};

type ExecuteInput = { readonly arguments: unknown };

/** The conversation every lead job forks from. */
const LEAD_CONVERSATION = 'lead';

/** What the submit tool tells the model when its submission is accepted. */
const ACCEPTED = 'accepted';

/** The name of the submit tool of every lead job. */
const SUBMIT_NAME = 'submit';

/** A rejected submission reaches the model as a tool error, and the job goes on. An accepted one ends the job. */
class SubmitTool<Value> {
  readonly #tool: Tool;
  readonly #accepted: Value[] = [];

  constructor({ accept, description, parameters }: SubmitToolInput<Value>) {
    const accepted = this.#accepted;

    async function execute({ arguments: value }: ExecuteInput): Promise<string> {
      const taken = accept({ value });

      accepted.push(taken);

      return await Promise.resolve(ACCEPTED);
    }

    this.#tool = { description, execute, name: SUBMIT_NAME, parameters };
  }

  /** The tool the agent runtime offers the model. */
  get tool(): Tool {
    return this.#tool;
  }

  /** The last accepted submission, or none. */
  readLast(): Option.Option<Value> {
    const last = this.#accepted.at(-1);

    return Option.fromUndefinedOr(last);
  }
}

function buildAgentInput({ instructions, job, maxRequests, message, ports, submit }: BuildAgentInputInput): AgentInput {
  return {
    conversation: LEAD_CONVERSATION,
    fork: true,
    instructions,
    job,
    ...(maxRequests !== undefined && { maxRequests }),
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
