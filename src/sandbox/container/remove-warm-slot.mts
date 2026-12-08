/** Force-removes a warm container and disposes its tracked host directory. */
import { settle } from '../../cases/index.mts';
import type { WarmSlot } from './constants.mts';
import { runDockerControl } from './run-docker-control.mts';

/** Input of `removeWarmSlot`. */
type RemoveWarmSlotInput = Readonly<{ slot: WarmSlot }>;

/** Stops and deletes the warm container, then removes its host directory. */
export async function removeWarmSlot({ slot }: RemoveWarmSlotInput): Promise<void> {
  async function removeContainer(): Promise<void> {
    await runDockerControl({ commandArguments: ['rm', '--force', slot.name], dockerEnv: slot.dockerEnv });
  }

  await settle({ run: removeContainer });
  await slot.disposeDirectory();
}
