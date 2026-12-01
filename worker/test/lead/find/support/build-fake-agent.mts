/** A scripted agent runtime for lead tests. It never calls a model. */

import type { AgentInput, AgentOutcome, RunAgent } from '../../../../protocol/index.mts';

/** Input of `buildFakeAgent`: the outcomes to return, one per job, in order. */
export type BuildFakeAgentInput = { readonly outcomes: readonly AgentOutcome[] };

/** A fake agent and the inputs it was called with. */
export type FakeAgent = { readonly inputs: readonly AgentInput[]; readonly runAgent: RunAgent };

const NO_OUTCOME = { costUsd: 0, failed: { kind: 'no_submission', message: 'the fake agent has no outcome left' } } as const;

/** Returns the scripted outcomes in order, and a `no_submission` failure once they run out. */
export function buildFakeAgent({ outcomes }: BuildFakeAgentInput): FakeAgent {
  const inputs: AgentInput[] = [];

  const runAgent: RunAgent = async (input) => {
    const outcome = outcomes.at(inputs.length) ?? NO_OUTCOME;

    inputs.push(input);

    return await Promise.resolve(outcome);
  };

  return { inputs, runAgent };
}
