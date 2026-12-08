/** Reusable pool of warm container slots for one job lifecycle, with async sequential trash reaping. */
import { Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { startWarmSlot } from './boot-warm-slot.mts';
import type { AcquireWarmSlotInput, PinnedDeps, ReleaseWarmSlotInput, WarmContainerPool, WarmSlot } from './constants.mts';
import { type ContainerUser, readContainerUser } from './read-container-user.mts';
import { removeWarmSlot } from './remove-warm-slot.mts';
import { resetWarmSlot } from './reset-warm-slot.mts';
import { createTrashReaper } from './trash-reaper.mts';

/** Concurrency used when tearing down warm containers at job close. */
const CLOSE_CONCURRENCY = 8;

/** Input of `createWarmContainerPool`. */
type CreateWarmContainerPoolInput = Readonly<{ signal: AbortSignal }>;

type BuildSlotKeyInput = Readonly<{
  gid: number;
  image: string;
  memoryBytes: number;
  pinnedDeps: PinnedDeps;
  projectRoot: string;
  uid: number;
}>;

function buildSlotKey({ gid, image, memoryBytes, pinnedDeps, projectRoot, uid }: BuildSlotKeyInput): string {
  const pinned = pinnedDeps.dirs.join(',');
  const cacheFlag = String(pinnedDeps.hasNodeCache);

  return `${image}\0${projectRoot}\0${String(uid)}:${String(gid)}\0${String(memoryBytes)}\0${pinned}\0${cacheFlag}`;
}

async function removeAllSlots(slots: readonly WarmSlot[]): Promise<void> {
  const removing = Effect.forEach(slots, (slot) => Effect.promise(async () => await removeWarmSlot({ slot })), {
    concurrency: CLOSE_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(removing);
}

async function tryResetSlot(slot: WarmSlot): Promise<Result.Result<string, unknown>> {
  async function resetSlot(): Promise<string> {
    return await resetWarmSlot({ slot });
  }

  return await settle({ run: resetSlot });
}

type StartTrackedInput = AcquireWarmSlotInput & Readonly<{ image: string; key: string; user: ContainerUser }>;

class WarmPoolState {
  readonly #activeSlots = new Set<WarmSlot>();
  readonly #closeTasks = new Map<string, Promise<void>>();
  readonly #idleSlotLists = new Map<string, readonly WarmSlot[]>();
  #isClosed = false;
  readonly #reaper = createTrashReaper();
  readonly #signal: AbortSignal;

  constructor(signal: AbortSignal) {
    this.#signal = signal;
  }

  #isStopped(): boolean {
    return this.#isClosed || this.#signal.aborted;
  }

  #takeIdle(key: string): Option.Option<WarmSlot> {
    const bucket = this.#idleSlotLists.get(key) ?? [];
    const found = bucket.at(-1);

    if (found === undefined) {
      return Option.none();
    }

    const remaining = bucket.slice(0, -1);

    this.#idleSlotLists.set(key, remaining);

    return Option.some(found);
  }

  #putIdle(slot: WarmSlot): void {
    const bucket = this.#idleSlotLists.get(slot.key) ?? [];

    this.#idleSlotLists.set(slot.key, [...bucket, slot]);
  }

  async #startTracked({ image, key, limits, pinnedDeps, projectRoot, settings, tracker, user }: StartTrackedInput): Promise<Option.Option<WarmSlot>> {
    const started = await startWarmSlot({ dockerEnv: settings.docker, image, key, memoryBytes: limits.memoryBytes, pinnedDeps, projectRoot, tracker, user });

    if (this.#isStopped()) {
      await removeWarmSlot({ slot: started });

      return Option.none();
    }

    this.#activeSlots.add(started);

    return Option.some(started);
  }

  async acquire(input: AcquireWarmSlotInput): Promise<Option.Option<WarmSlot>> {
    if (this.#isStopped() || Option.isNone(input.settings.image) || input.limits.cpuSeconds !== undefined) {
      return Option.none();
    }

    const image = input.settings.image.value;
    const user = await readContainerUser({ project: input.projectRoot });
    const key = buildSlotKey({ gid: user.gid, image, memoryBytes: input.limits.memoryBytes, pinnedDeps: input.pinnedDeps, projectRoot: input.projectRoot, uid: user.uid });
    const reused = this.#takeIdle(key);

    if (Option.isSome(reused)) {
      this.#activeSlots.add(reused.value);

      return reused;
    }

    return await this.#startTracked({ ...input, image, key, user });
  }

  async release({ isReusable, slot }: ReleaseWarmSlotInput): Promise<void> {
    this.#activeSlots.delete(slot);

    if (!isReusable || this.#isStopped()) {
      await removeWarmSlot({ slot });

      return;
    }

    const cleaned = await tryResetSlot(slot);

    if (Result.isFailure(cleaned) || this.#isStopped()) {
      await removeWarmSlot({ slot });

      return;
    }

    this.#reaper.enqueue(cleaned.success);
    this.#putIdle(slot);
  }

  async #removeCurrentSlots(): Promise<void> {
    const allSlots = [...this.#activeSlots, ...[...this.#idleSlotLists.values()].flat()];

    this.#activeSlots.clear();
    this.#idleSlotLists.clear();
    await this.#reaper.drain();
    await removeAllSlots(allSlots);
  }

  async close(): Promise<void> {
    this.#isClosed = true;

    const pending = this.#closeTasks.get('close') ?? this.#removeCurrentSlots();

    this.#closeTasks.set('close', pending);
    await pending;
  }
}

/**
 * Creates a pool of warm containers tied to a job's `AbortSignal`. Idle slots are reused exclusively across runs with
 * identical image, project root, user, memory cap, and pinned dependency mounts; any run that times out, hits a limit,
 * or fails cleanup removes its slot instead of reusing it. Closing drains background trash and removes every slot.
 */
export function createWarmContainerPool({ signal }: CreateWarmContainerPoolInput): WarmContainerPool {
  const pool = new WarmPoolState(signal);

  signal.addEventListener('abort', () => {
    void pool.close();
  }, { once: true });

  async function acquire(input: AcquireWarmSlotInput): Promise<Option.Option<WarmSlot>> {
    return await pool.acquire(input);
  }

  async function close(): Promise<void> {
    await pool.close();
  }

  async function release(input: ReleaseWarmSlotInput): Promise<void> {
    await pool.release(input);
  }

  return { acquire, close, release };
}
