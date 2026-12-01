/** A fake `RunAgent` that plays a scripted model, the way the agent runtime treats tools and submissions. */

import { Effect, Exit } from 'effect';
import type { AgentInput, AgentOutcome, RunAgent, Tool } from '../../../protocol/index.mts';
import { checkJsonSchema } from './check-json-schema.mts';

/** One tool call of the script. A call of the job's submit tool that is accepted ends the job. */
export type ScriptStep = { readonly arguments: unknown; readonly tool: string };

/** Input of a plan: the job the model is asked to do. */
export type PlanInput = { readonly agent: AgentInput };

/** What the scripted model calls for one job. */
export type Plan = (input: PlanInput) => readonly ScriptStep[];

/** One job the model was asked to do, and every tool error it got back. */
export type PlayedJob = { readonly errors: readonly string[]; readonly input: AgentInput };

/** Input of `buildScriptedModel`. */
export type BuildScriptedModelInput = { readonly costUsd: number; readonly plan: Plan };

/** The fake, and every job it played so far. */
export type ScriptedModel = { readonly jobs: readonly PlayedJob[]; readonly runAgent: RunAgent };

type CallToolInput = { readonly step: ScriptStep; readonly tool: Tool };

/** Validates the arguments against the tool's JSON Schema, then runs it. Returns the error the model would read. */
type CallNamedInput = { readonly step: ScriptStep; readonly tools: readonly Tool[] };

async function callTool({ step, tool }: CallToolInput): Promise<readonly string[]> {
  const problems = checkJsonSchema({ path: 'arguments', schema: tool.parameters, value: step.arguments });

  if (problems.length > 0) {
    return problems;
  }

  const run = Effect.tryPromise(async () => await tool.execute({ arguments: step.arguments }));
  const exit = await Effect.runPromiseExit(run);

  if (Exit.isSuccess(exit)) {
    return [];
  }

  return [String(exit.cause)];
}

/** Calls the tool the step names, or returns the error of a tool that does not exist. */
async function callNamed({ step, tools }: CallNamedInput): Promise<readonly string[]> {
  const tool = tools.find((each) => each.name === step.tool);

  if (tool === undefined) {
    return [`no tool named ${step.tool}`];
  }

  return await callTool({ step, tool });
}

/** Builds the fake. Each job runs its plan's steps in order and ends at the first accepted submission. */
export function buildScriptedModel({ costUsd, plan }: BuildScriptedModelInput): ScriptedModel {
  const jobs: PlayedJob[] = [];

  async function runAgent(input: AgentInput): Promise<AgentOutcome> {
    const played: string[] = [];
    const tools = [...input.tools, input.submit];

    jobs.push({ errors: played, input });

    for (const [turn, step] of plan({ agent: input }).entries()) {
      // oxlint-disable-next-line no-await-in-loop -- The model's turns run one after another, as a real conversation does.
      const errors = await callNamed({ step, tools });

      played.push(...errors);

      if (errors.length === 0 && step.tool === input.submit.name) {
        return { costUsd, submitted: step.arguments, turns: turn + 1 };
      }
    }

    return { costUsd, failed: { kind: 'no_submission', message: 'the script ended with no accepted submission' } };
  }

  return { jobs, runAgent };
}
