import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { settle } from '../../cases/index.mts';
import { killGroup } from './kill-group.mts';
import type { Running, SandboxCommand } from './process-types.mts';

const STOP_TIMEOUT_MS = 30_000;

/** Input of a stop: the command, for its `stop` step, and the running process. */
type StopRunInput = Readonly<{ command: SandboxCommand; running: Running }>;

async function runStopCommand(stop: readonly string[]): Promise<void> {
  const file = stop.at(0);

  if (file === undefined) {
    return;
  }

  const commandArguments = stop.slice(1);
  const child = execFile(file, commandArguments, { timeout: STOP_TIMEOUT_MS });

  await once(child, 'exit');
}

/** End a run that passed its wall time: stop a container, then kill the whole process group and wait for the exit. */
export async function stopRun({ command, running }: StopRunInput): Promise<void> {
  const stop = command.stop ?? [];

  async function runStop(): Promise<void> {
    await runStopCommand(stop);
  }

  await settle({ run: runStop });
  await killGroup({ running });
}
