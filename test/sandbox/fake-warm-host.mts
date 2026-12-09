/** Offline fake container host for deterministic `WarmPoolState` concurrency tests. */

import { join } from 'node:path';
import type { createWarmContainerPool } from 'tenet/sandbox';

export type WarmPoolPorts = NonNullable<Parameters<typeof createWarmContainerPool>[0]['ports']>;
export type WarmSlot = Parameters<WarmPoolPorts['removeSlot']>[0]['slot'];

const TEST_UID = 1_000;
const FAKE_TMP_ROOT = '/tmp';

export type FakeContainerHost = Readonly<{
  liveContainers: ReadonlySet<string>;
  ports: WarmPoolPorts;
  readStartedCount: () => number;
}>;

type CreateHostInput = Readonly<{
  onReadUser?: () => Promise<void>;
  onResetSlot?: (slot: WarmSlot) => Promise<void>;
  onStartSlot?: () => Promise<void>;
}>;

type BuildSlotInput = Parameters<WarmPoolPorts['startSlot']>[0] & Readonly<{ name: string }>;
type SlotOpInput = Readonly<{ slot: WarmSlot }>;

async function disposeNoopDirectory(): Promise<void> {
  await Promise.resolve();
}

function buildFakeSlot({ dockerEnv, key, name, pinnedDeps, user }: BuildSlotInput): WarmSlot {
  const baseDir = join(FAKE_TMP_ROOT, name);

  return {
    directory: baseDir,
    disposeDirectory: disposeNoopDirectory,
    dockerEnv,
    filesDir: join(baseDir, 'files'),
    goCacheDir: join(baseDir, 'go-cache'),
    key,
    name,
    nodeCacheDir: join(baseDir, 'cache'),
    pinnedDirs: new Set(pinnedDeps.dirs),
    projectDir: join(baseDir, 'project'),
    tmpDir: join(baseDir, 'tmp'),
    trashDir: join(baseDir, 'trash'),
    user,
  };
}

/** Creates an in-memory container host tracking live containers across start, reset, and remove calls. */
export function createFakeHost({ onReadUser, onResetSlot, onStartSlot }: CreateHostInput): FakeContainerHost {
  const liveContainers = new Set<string>();
  let nextId = 0;

  async function readUser(): Promise<{ readonly doesHandCopy: boolean; readonly doesOwnProject: boolean; readonly gid: number; readonly uid: number }> {
    await onReadUser?.();

    return { doesHandCopy: false, doesOwnProject: true, gid: TEST_UID, uid: TEST_UID };
  }

  async function removeSlot({ slot }: SlotOpInput): Promise<void> {
    liveContainers.delete(slot.name);
    await Promise.resolve();
  }

  async function resetSlot({ slot }: SlotOpInput): Promise<string> {
    await onResetSlot?.(slot);

    return join(FAKE_TMP_ROOT, `trash-${slot.name}`);
  }

  async function startSlot(startInput: Parameters<WarmPoolPorts['startSlot']>[0]): Promise<WarmSlot> {
    await onStartSlot?.();

    nextId += 1;

    const name = `warm-slot-${String(nextId)}`;

    liveContainers.add(name);

    return buildFakeSlot({ ...startInput, name });
  }

  function readStartedCount(): number {
    return nextId;
  }

  const ports: WarmPoolPorts = { readUser, removeSlot, resetSlot, startSlot };

  return { liveContainers, ports, readStartedCount };
}
