import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { settle } from '../settle.mts';

/** How long the stop of what uses a view, such as a container, may take. */
const STOP_TIMEOUT_MS = 10_000;

/** Run a view's stop command, when it has one, and wait for it to end, however it ends. */
export async function runStopCommand(stop: readonly string[]): Promise<void> {
  const [file, ...commandArguments] = stop;

  if (file === undefined) {
    return;
  }

  const child = execFile(file, commandArguments, { timeout: STOP_TIMEOUT_MS });

  async function waitForExit(): Promise<void> {
    await once(child, 'exit');
  }

  await settle({ run: waitForExit });
}
