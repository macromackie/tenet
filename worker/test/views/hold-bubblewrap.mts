import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { makeProject, runTool } from '../sandbox/index.mts';
import type { StartProcessWorkerInput } from './start-process-worker.mts';

/** Input of `holdBubblewrap`: the test's context, and the sleep length that names the run. */
export type HoldBubblewrapInput = Readonly<{ context: TestContext; seconds: string }>;

/** A command for the process worker, and the check that says it reached the point it is held at. */
type HeldBubblewrap = StartProcessWorkerInput & Readonly<{ isReady: () => Promise<boolean> }>;

/** Opens the pipe bubblewrap blocks on as fd 4 and its info file as fd 5, then becomes bubblewrap. */
const OPEN_FDS = 'f=$1; i=$2; shift 2; exec "$@" 4<>"$f" 5>"$i"';

/**
 * A bubblewrap command held between the two steps of its start by its own option. The outer process sets its
 * parent-death signal, writes the info file, then blocks on a pipe that nobody writes, so its cloned child waits on the
 * event file descriptor that would let it go on. `isReady` holds once the info file is written.
 */
export async function holdBubblewrap({ context, seconds }: HoldBubblewrapInput): Promise<HeldBubblewrap> {
  const folder = await makeProject({ context, files: {} });
  const fifo = join(folder, 'block');
  const info = join(folder, 'info.json');

  await runTool({ commandArguments: [fifo], file: 'mkfifo' });

  const bwrap = ['/usr/bin/bwrap', '--unshare-user', '--die-with-parent', '--info-fd', '5', '--userns-block-fd', '4', '--ro-bind', '/', '/'];

  async function readInfo(): Promise<string> {
    return await readFile(info, 'utf-8');
  }

  async function isReady(): Promise<boolean> {
    const read = await settle({ run: readInfo });

    return Result.getOrElse(read, () => '').includes('child-pid');
  }

  return { commandArguments: ['-c', OPEN_FDS, 'tenet-test', fifo, info, ...bwrap, 'sleep', seconds], file: '/bin/sh', isReady };
}
