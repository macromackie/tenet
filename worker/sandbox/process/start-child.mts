import { spawn } from 'node:child_process';
import type { FileHandle } from 'node:fs/promises';
import type { Running, SandboxCommand } from './process-types.mts';
import { readStatus } from './read-status.mts';
import { waitForExit } from './wait-for-exit.mts';

const STATUS_FD_INDEX = 3;

/** Input of `startChild`: the command, and the open output file both its output streams go to. */
type StartChildInput = Readonly<{ command: SandboxCommand; handle: FileHandle }>;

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
