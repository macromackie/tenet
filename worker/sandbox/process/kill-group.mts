import { kill } from 'node:process';
import { type Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Running } from './process-types.mts';

/** Input of `killGroup`: the running process whose group is killed. */
type KillGroupInput = Readonly<{ running: Running }>;

/**
 * Kill the whole process group of a running command and wait for the command to exit. The kill is sent before the
 * first wait, so a caller that does not wait has still sent it.
 */
export async function killGroup({ running }: KillGroupInput): Promise<void> {
  async function waitExit(): Promise<Option.Option<number>> {
    return await running.exit;
  }

  const { pid } = running.child;

  if (pid !== undefined) {
    // The group may already be gone, which is fine.
    Result.try(() => kill(-pid, 'SIGKILL'));
  }

  await settle({ run: waitExit });
}
