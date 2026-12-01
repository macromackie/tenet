import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { kill } from 'node:process';
import { Effect, Result } from 'effect';
import { settle } from '../../cases/index.mts';

/** How many processes are checked and killed at once. */
const KILL_CONCURRENCY = 4;

/** Input of `killHeld`: the ids a test read while its worker held the processes, and the sleep length that names them. */
export type KillHeldInput = Readonly<{ pids: readonly number[]; seconds: string }>;

/** Input of `killIfMarked`: one process id, and the sleep length that names the test's processes. */
type KillIfMarkedInput = Readonly<{ pid: number; seconds: string }>;

async function killIfMarked({ pid, seconds }: KillIfMarkedInput): Promise<void> {
  const name = String(pid);
  const file = join('/proc', name, 'cmdline');

  async function readCommandLine(): Promise<string> {
    return await readFile(file, 'utf-8');
  }

  const read = await settle({ run: readCommandLine });
  // The command line ends with a null byte, so every word of it, the last too, is followed by a space here.
  const line = Result.getOrElse(read, () => '').replaceAll('\0', ' ');

  if (line.includes(`sleep ${seconds} `)) {
    // The process may end between the read and the kill, which is fine.
    Result.try(() => kill(pid, 'SIGKILL'));
  }
}

/**
 * Kill what a test's worker started and left, by the ids the test read while the worker held them, so a failing run
 * leaves nothing behind. An id that names another process by now is left alone.
 */
export async function killHeld({ pids, seconds }: KillHeldInput): Promise<void> {
  const killing = Effect.forEach(pids, (pid) => Effect.promise(async () => await killIfMarked({ pid, seconds })), {
    concurrency: KILL_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(killing);
}
