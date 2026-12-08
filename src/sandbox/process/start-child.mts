/** Starting a detached child process with merged output and optional bubblewrap status pipe. */
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import type { FileHandle } from 'node:fs/promises';
import { constants } from 'node:os';
import { Readable } from 'node:stream';
import { Option } from 'effect';
import type { Running, SandboxCommand } from './process-types.mts';

const STATUS_FD_INDEX = 3;
const SIGNAL_EXIT_BASE = 128;

type ReadCodeInput = Readonly<{ code: unknown; signal: unknown }>;
type StartChildInput = Readonly<{ command: SandboxCommand; handle: FileHandle }>;

function readCode({ code, signal }: ReadCodeInput): Option.Option<number> {
  if (typeof code === 'number') {
    return Option.some(code);
  }

  if (typeof signal === 'string' && signal in constants.signals) {
    const value: unknown = Reflect.get(constants.signals, signal);
    const number = Number(value);

    return Option.some(SIGNAL_EXIT_BASE + number);
  }

  return Option.none();
}

async function waitForExit(child: ChildProcess): Promise<Option.Option<number>> {
  const values: readonly unknown[] = await once(child, 'exit');
  const [code, signal] = values;

  return readCode({ code, signal });
}

async function readStatus(stream: unknown): Promise<string> {
  if (!(stream instanceof Readable)) {
    return '';
  }

  const chunks: string[] = [];

  stream.setEncoding('utf-8');

  for await (const chunk of stream) {
    const text = String(chunk);

    chunks.push(text);
  }

  return chunks.join('');
}

function readStatusStdio(hasStatusFd: boolean): 'ignore' | 'pipe' {
  if (hasStatusFd) {
    return 'pipe';
  }

  return 'ignore';
}

/**
 * Start a command detached, so it leads a process group of its own that can be killed as a whole, with its output and
 * error in the output file and, when asked, a status pipe on fd 3.
 */
export function startChild({ command, handle }: StartChildInput): Running {
  const statusStdio = readStatusStdio(command.hasStatusFd);

  const child = spawn(command.file, command.commandArguments, {
    cwd: command.cwd,
    detached: true,
    env: command.env,
    stdio: ['ignore', handle.fd, handle.fd, statusStdio],
  });

  const stream = child.stdio.at(STATUS_FD_INDEX);
  const exit = waitForExit(child);
  const status = readStatus(stream);

  return { child, exit, status };
}
