/** Turns a job's tools and submit tool into one pi-durable extension. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { awaitWithContext, type Context } from '@earendil-works/chord/context';
import { type TSchema, Type } from '@earendil-works/pi-ai';
import {
  defineExtension,
  defineTool,
  type Extension,
  type GenerationHooks,
  GenerationTask,
  hook,
  type ToolExecutionResult,
  type ToolRegistration,
} from '@earendil-works/pi-durable';
import { Option, Schema } from 'effect';
import type { Tool } from '../../protocol/index.mts';
import type { ActiveJob } from '../session/index.mts';
import { StoreError } from './store-error.mts';

const decodeJson = Schema.decodeUnknownOption(Schema.MutableJson, { onExcessProperty: 'error' });

/** Input of `buildExtension`. */
type BuildExtensionInput = {
  readonly job: ActiveJob;
  readonly key: string;
  readonly submit: Tool;
  readonly tools: readonly Tool[];
};

/** The extension of one job and the tools it offers, submit tool last. */
export type JobExtension = { readonly extension: Extension; readonly tools: readonly ToolRegistration[] };

type RenderOutputInput = { readonly output: unknown };

function renderOutput({ output }: RenderOutputInput): string {
  if (typeof output === 'string') {
    return output;
  }

  return JSON.stringify(output);
}

/** Runs a function in the async context the job was started in. */
type RunInJob = ReturnType<typeof AsyncLocalStorage.snapshot>;

/** Input of `readParameters`. */
type ReadParametersInput = { readonly tool: Tool };

/** Input of `registerTool`. `runInJob` runs the tool in the async context of the job's caller. */
type RegisterToolInput = ReadParametersInput & { readonly runInJob: RunInJob };

/** The tool's JSON Schema as pi-ai takes it. pi-durable validates every call against it before `execute`. */
function readParameters({ tool }: ReadParametersInput): TSchema {
  // oxlint-disable-next-line new-cap -- TypeBox names its schema builders in PascalCase.
  return Type.Unsafe<unknown>(tool.parameters);
}

/**
 * Registers one tool. pi-durable runs a tool call from its own task loop, in whatever async context that loop has, so
 * the call is run in the job's: the events a tool emits reach the work that started the job. The call is awaited only
 * until the job is aborted, so a cancelled job ends at once and frees its slot instead of waiting for a tool that may
 * run until its own timeout. Work the tool started is not stopped.
 */
function registerTool({ runInJob, tool }: RegisterToolInput): ToolRegistration {
  const parameters = readParameters({ tool });

  async function execute(toolArguments: unknown, ...rest: readonly [unknown, Context]): Promise<ToolExecutionResult> {
    const [, context] = rest;
    const running = runInJob(tool.execute, { arguments: toolArguments });
    const output = await awaitWithContext(running, context);
    const text = renderOutput({ output });

    return { content: [{ text, type: 'text' }] };
  }

  return defineTool({ description: tool.description, execute, name: tool.name, parameters, replay: 'safe' });
}

type RegisterSubmitInput = { readonly key: string; readonly runInJob: RunInJob; readonly submit: Tool };

/** The submit tool keeps its arguments, tagged with the job key, and ends the run. */
function registerSubmit({ key, runInJob, submit }: RegisterSubmitInput): ToolRegistration {
  const parameters = readParameters({ tool: submit });

  async function execute(toolArguments: unknown): Promise<ToolExecutionResult> {
    const value = decodeJson(toolArguments);

    if (Option.isNone(value)) {
      throw new StoreError({ message: 'the submission is not JSON' });
    }

    const output = await runInJob(submit.execute, { arguments: toolArguments });
    const text = renderOutput({ output });

    return { content: [{ text, type: 'text' }], control: { terminate: true }, details: { key, value: value.value } };
  }

  return defineTool({ description: submit.description, execute, name: submit.name, parameters, replay: 'safe' });
}

/** Builds the job's extension. A turn that answers in text without submitting is told to submit, at most twice. */
export function buildExtension({ job, key, submit, tools }: BuildExtensionInput): JobExtension {
  const runInJob = AsyncLocalStorage.snapshot();
  const registered = [...tools.map((tool) => registerTool({ runInJob, tool })), registerSubmit({ key, runInJob, submit })];
  const reminder = `Finish by calling ${submit.name}.`;

  const onYield: GenerationHooks['onYield'] = () => {
    if (!job.canNudge()) {
      return;
    }

    return { continue: reminder };
  };

  const nudge = hook(GenerationTask, { onYield });
  const extension = defineExtension({ hooks: [nudge], name: `job:${key}`, tools: registered });

  return { extension, tools: registered };
}
