import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { execPath as processExecPath } from 'node:process';
import { Option, Result } from 'effect';
import { settle } from '../cases/index.mts';
import { IS_BUN_RUNTIME, isCompiledBunBinary } from './is-compiled-bun-binary.mts';

const BUN_COMMAND = 'bun';
const NODE_COMMAND = 'node';
const NODE_TEST_FLAG = '--test';
const BUN_TEST_SUBCOMMAND = 'test';
const REWRITTEN_COMMANDS: ReadonlySet<string> = new Set([BUN_COMMAND, NODE_COMMAND]);

/** Input of `resolveCheckCommand`: the command, its extra environment, and optional runtime overrides for tests. */
type ResolveCheckCommandInput = Readonly<{
  argv: readonly string[];
  env?: Readonly<Record<string, string>>;
  execPath?: string;
  hasNodeOnPath?: boolean;
  isBun?: boolean;
  path?: string;
}>;

/** Resolved command, environment, and host binary paths that the sandbox must expose read-only. */
export type ResolvedCheckCommand = Readonly<{
  argv: readonly string[];
  env: Readonly<Record<string, string>>;
  readableFiles: readonly string[];
}>;

type HasExecutableInput = Readonly<{ name: string; path: string }>;

type RewriteArgsInput = Readonly<{ args: readonly string[]; program: string }>;

type RewriteCommandInput = Readonly<{
  args: readonly string[];
  env: Readonly<Record<string, string>>;
  execPath: string;
}>;

type ShouldUseBunBinaryInput = Readonly<{
  execPath: string;
  hasNodeOnPath: Option.Option<boolean>;
  isBun: boolean;
  path: string;
  program: string;
}>;

async function isExecutableFile(candidate: string): Promise<boolean> {
  async function checkAccess(): Promise<void> {
    await access(candidate, constants.X_OK);
  }

  const checked = await settle({ run: checkAccess });

  return Result.isSuccess(checked);
}

async function hasExecutableOnPath({ name, path }: HasExecutableInput): Promise<boolean> {
  for (const directory of path.split(delimiter)) {
    if (directory.length === 0) {
      continue;
    }

    const candidate = join(directory, name);

    // oxlint-disable-next-line no-await-in-loop -- PATH lookup stops at the first matching directory.
    if (await isExecutableFile(candidate)) {
      return true;
    }
  }

  return false;
}

async function shouldRewriteToBun({ execPath, hasNodeOnPath, isBun, path, program }: ShouldUseBunBinaryInput): Promise<boolean> {
  if (!isBun || execPath.length === 0) {
    return false;
  }

  if (isCompiledBunBinary({ execPath, isBun })) {
    return true;
  }

  if (program === NODE_COMMAND && Option.isSome(hasNodeOnPath)) {
    return !hasNodeOnPath.value;
  }

  const commandAvailable = await hasExecutableOnPath({ name: program, path });

  return !commandAvailable;
}

function buildRewrittenArgs({ args, program }: RewriteArgsInput): readonly string[] {
  const [first, ...rest] = args;

  if (program === NODE_COMMAND && first === NODE_TEST_FLAG) {
    return [BUN_TEST_SUBCOMMAND, ...rest];
  }

  return args;
}

function buildRewrittenCommand({ args, env, execPath }: RewriteCommandInput): ResolvedCheckCommand {
  return {
    argv: [execPath, ...args],
    env: { ...env, BUN_BE_BUN: '1' },
    readableFiles: [execPath],
  };
}

/**
 * Rewrite `["node", ...args]` and `["bun", ...args]` checks to execute through the compiled Bun binary with
 * `BUN_BE_BUN=1` so JS/TS checks run offline without Node or a separate Bun shim on `PATH`. Translates
 * `node --test ...` to `test ...` for Bun's test runner. Under plain `bun`, only rewrites when the requested binary is
 * absent from `PATH`. Leaves plain `node` and other commands untouched.
 */
export async function resolveCheckCommand({
  argv,
  env = {},
  execPath = processExecPath,
  hasNodeOnPath,
  isBun = IS_BUN_RUNTIME,
  path = '',
}: ResolveCheckCommandInput): Promise<ResolvedCheckCommand> {
  const [program, ...args] = argv;

  if (program === undefined || !REWRITTEN_COMMANDS.has(program)) {
    return { argv, env, readableFiles: [] };
  }

  const nodeOverride = Option.fromUndefinedOr(hasNodeOnPath);
  const shouldRewrite = await shouldRewriteToBun({ execPath, hasNodeOnPath: nodeOverride, isBun, path, program });

  if (!shouldRewrite) {
    return { argv, env, readableFiles: [] };
  }

  const rewrittenArgs = buildRewrittenArgs({ args, program });

  return buildRewrittenCommand({ args: rewrittenArgs, env, execPath });
}
