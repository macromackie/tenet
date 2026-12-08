/** The `run` tool: runs one command in the sandbox, on the project. */
import { Option, Schema } from 'effect';
import type { Isolated, IsolatedInput, RunIsolated, Tool } from '../../protocol/index.mts';
import { resolveProjectPath } from './resolve-project-path.mts';
import { ToolError } from './tool-error.mts';

/** At most this many characters of the output's end go back to the model. */
const OUTPUT_TAIL_CHARS = 8_000;

/** Wall-time cap for an exploratory agent `run` tool call (30s) so hung prompts fail fast instead of stalling 2 minutes. */
const AGENT_RUN_WALL_MS = 30_000;
const AGENT_RUN_LIMITS = { wallMs: AGENT_RUN_WALL_MS } as const;

/** Input of `createRunTool`. */
type CreateRunToolInput = {
  /** A case's edits or tree, which every command's view lays over the project. */
  readonly case?: Pick<IsolatedInput, 'edits' | 'tree'>;
  /** The project root on the host. */
  readonly root: string;
  readonly runIsolated: RunIsolated;
  /** The scope, relative to the root, and the default working folder. */
  readonly scope: string;
};

const OptionalText = Schema.OptionFromOptionalKey(Schema.String);
const Argv = Schema.NonEmptyArray(Schema.String);
const RunArguments = Schema.Struct({ argv: Argv, cwd: OptionalText });

const decodeArguments = Schema.decodeUnknownOption(RunArguments, { onExcessProperty: 'error' });

const RUN_PARAMETERS = {
  additionalProperties: false,
  properties: {
    argv: { description: 'The command and its arguments.', items: { type: 'string' }, minItems: 1, type: 'array' },
    cwd: { description: 'Working folder relative to the project root. Defaults to the scope.', type: 'string' },
  },
  required: ['argv'],
  type: 'object',
} as const satisfies Tool['parameters'];

type FormatResultInput = { readonly isolated: Isolated };

function formatResult({ isolated }: FormatResultInput): string {
  const exit = String(isolated.exit);
  const head = `exit ${exit} (${isolated.ended}) in ${String(isolated.ms)} ms`;
  const tail = isolated.output.slice(-OUTPUT_TAIL_CHARS);
  const cut = isolated.truncated || tail.length < isolated.output.length;

  if (cut) {
    return `${head}, output cut to its end\n${tail}`;
  }

  return `${head}\n${tail}`;
}

type ExecuteRunInput = CreateRunToolInput & { readonly arguments: unknown };

async function executeRun({ arguments: given, ...input }: ExecuteRunInput): Promise<string> {
  const run = decodeArguments(given);

  if (Option.isNone(run)) {
    throw new ToolError({ message: 'the arguments do not match the run schema' });
  }

  const cwd = Option.getOrElse(run.value.cwd, () => input.scope);
  const own = Option.none<string>();
  const allowed = resolveProjectPath({ hidden: [], own, path: cwd, root: input.root });

  if ('refused' in allowed) {
    return allowed.refused;
  }

  const isolated = await input.runIsolated({ ...input.case, argv: run.value.argv, cwd: allowed.path, limits: AGENT_RUN_LIMITS, root: input.root, scope: input.scope });

  return formatResult({ isolated });
}

const RUN_DESCRIPTION =
  'Runs one command in the sandbox, without network, on the project. Returns the exit code and the end of the output.';

/**
 * Creates the `run` tool. Each call runs `argv` in the sandbox, on the project with the case laid over it when there is
 * one, and returns the exit code and the output's tail.
 */
export function createRunTool(input: CreateRunToolInput): Tool {
  async function execute(call: { readonly arguments: unknown }): Promise<string> {
    return await executeRun({ ...input, arguments: call.arguments });
  }

  return { description: RUN_DESCRIPTION, execute, name: 'run', parameters: RUN_PARAMETERS };
}
