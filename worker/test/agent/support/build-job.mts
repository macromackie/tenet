/** An agent job with test defaults, and the submit tool the replay tests use. */
import type { AgentInput, Tool } from '../../../protocol/index.mts';

async function acceptState(): Promise<string> {
  return await Promise.resolve('submitted');
}

/** A submit tool whose one field `state` must be `holds` or `violated`. */
export const SUBMIT_STATE = {
  description: 'Finish the job with the state.',
  execute: acceptState,
  name: 'submit',
  parameters: {
    additionalProperties: false,
    properties: { state: { enum: ['holds', 'violated'], type: 'string' } },
    required: ['state'],
    type: 'object',
  },
} as const satisfies Tool;

/** Input of `buildJob`. */
export type BuildJobInput = Partial<AgentInput>;

/** A `check` job of the `keepers/refunds` conversation, forked, unless the input says otherwise. */
export function buildJob(input: BuildJobInput): AgentInput {
  return {
    conversation: 'keepers/refunds',
    fork: true,
    instructions: 'You keep the contract refunds.',
    job: 'check',
    message: 'Check the change.',
    model: 'test/model',
    role: 'keeper',
    submit: SUBMIT_STATE,
    tools: [],
    ...input,
  };
}
