/** A fake agent runtime that plays a scripted model: it calls tools and the submit tool in a fixed order. */

import { Effect, Option, Result } from 'effect';
import type { AgentFailure, AgentInput, AgentOutcome, RunAgent, Tool } from '../../../protocol/index.mts';
import { listSchemaErrors } from './list-schema-errors.mts';

/** One scripted model turn: a call of the named tool with these arguments. */
export type Turn = { readonly arguments: unknown; readonly tool: string };

/** What came back from one tool call: its result, or the error the model was shown. */
export type ToolReply = { readonly error: Option.Option<string>; readonly tool: string };

/** Input of `buildFakeAgent`. With a `failure`, every job fails that way before any turn. */
export type BuildFakeAgentInput = { readonly failure: Option.Option<AgentFailure>; readonly turns: readonly Turn[] };

/** The fake runtime, every job input it received, and every reply the model saw. */
export type FakeAgent = {
  readonly inputs: readonly AgentInput[];
  readonly replies: readonly ToolReply[];
  readonly runAgent: RunAgent;
};

type CallToolInput = { readonly tool: Tool; readonly turn: Turn };

type FindToolInput = { readonly input: AgentInput; readonly turn: Turn };

/** A cost each fake job reports, so a caller that sums costs sees a number. */
const FAKE_COST_USD = 0;

function findTool({ input, turn }: FindToolInput): Option.Option<Tool> {
  const tools = [...input.tools, input.submit];
  const found = tools.find((tool) => tool.name === turn.tool);

  return Option.fromUndefinedOr(found);
}

/** The message a model sees for a tool that threw. */
function readMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return 'the tool failed';
}

/** Input of `executeTool`: one tool and the turn, as for `callTool`. */
type ExecuteToolInput = CallToolInput;

/** Runs the tool and returns the message of what it threw, if it threw. */
async function executeTool({ tool, turn }: ExecuteToolInput): Promise<Option.Option<string>> {
  async function execute(): Promise<unknown> {
    return await tool.execute({ arguments: turn.arguments });
  }

  const attempt = Effect.tryPromise({ catch: readMessage, try: execute });
  const settling = Effect.result(attempt);
  const settled = await Effect.runPromise(settling);

  return Result.getFailure(settled);
}

/** Validates the arguments against the tool's JSON Schema, then runs it. A refusal or a throw becomes the error. */
async function callTool({ tool, turn }: CallToolInput): Promise<ToolReply> {
  const errors = listSchemaErrors({ at: 'arguments', schema: tool.parameters, value: turn.arguments });

  if (errors.length > 0) {
    const listed = errors.join('; ');
    const error = Option.some(`the arguments do not match the schema: ${listed}`);

    return { error, tool: tool.name };
  }

  const failure = await executeTool({ tool, turn });

  return { error: failure, tool: tool.name };
}

/** Input of `runTurn`: the agent input and the turn, as for `findTool`. */
type RunTurnInput = FindToolInput;

/** Runs one turn: a call of a tool the job does not have is an error the model sees. */
async function runTurn({ input, turn }: RunTurnInput): Promise<ToolReply> {
  const tool = findTool({ input, turn });

  if (Option.isNone(tool)) {
    const error = Option.some(`there is no tool named ${turn.tool}`);

    return { error, tool: turn.tool };
  }

  return await callTool({ tool: tool.value, turn });
}

/**
 * Builds a `RunAgent` that plays `turns` in order, the way the real runtime treats them. The job ends at the first
 * submit call that `execute` accepts, with the arguments as `submitted`, and a job that runs out of turns ends with
 * `no_submission`.
 */
export function buildFakeAgent({ failure, turns }: BuildFakeAgentInput): FakeAgent {
  const inputs: AgentInput[] = [];
  const replies: ToolReply[] = [];

  async function runAgent(input: AgentInput): Promise<AgentOutcome> {
    inputs.push(input);

    if (Option.isSome(failure)) {
      return { costUsd: FAKE_COST_USD, failed: failure.value };
    }

    for (const [index, turn] of turns.entries()) {
      // oxlint-disable-next-line no-await-in-loop -- A scripted model makes one call per turn, in order.
      const reply = await runTurn({ input, turn });

      replies.push(reply);

      if (turn.tool === input.submit.name && Option.isNone(reply.error)) {
        return { costUsd: FAKE_COST_USD, submitted: turn.arguments, turns: index + 1 };
      }
    }

    return { costUsd: FAKE_COST_USD, failed: { kind: 'no_submission', message: 'the model ended without a submission' } };
  }

  return { inputs, replies, runAgent };
}
