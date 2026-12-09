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

/** Injectable container lifecycle operations for `createWarmContainerPool` (defaults to real Docker commands). */
type WarmPoolPorts = Readonly<{
  readUser: typeof readContainerUser;
  removeSlot: typeof removeWarmSlot;
  resetSlot: typeof resetWarmSlot;
  startSlot: typeof startWarmSlot;
}>;

const DEFAULT_PORTS = {
  readUser: readContainerUser,
  removeSlot: removeWarmSlot,
  resetSlot: resetWarmSlot,
  startSlot: startWarmSlot,
} as const satisfies WarmPoolPorts;

/** Input of `createWarmContainerPool`. */
type CreateWarmContainerPoolInput = Readonly<{ ports?: WarmPoolPorts; signal: AbortSignal }>;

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

type StartTrackedInput = AcquireWarmSlotInput & Readonly<{ image: string; key: string; user: ContainerUser }>;
type WarmPoolStateInput = Readonly<{ ports: WarmPoolPorts; signal: AbortSignal }>;

class WarmPoolState {
  readonly #activeSlots = new Set<WarmSlot>();
  readonly #closeTasks = new Map<string, Promise<void>>();
  readonly #idleSlotLists = new Map<string, readonly WarmSlot[]>();
  readonly #inFlightOps = new Set<Promise<void>>();
  #isClosed = false;
  readonly #ports: WarmPoolPorts;
  readonly #reaper = createTrashReaper();
  readonly #signal: AbortSignal;

  constructor({ ports, signal }: WarmPoolStateInput) {
    this.#ports = ports;
    this.#signal = signal;
  }

  #isStopped(): boolean {
    return this.#isClosed || this.#signal.aborted;
  }

  #hasIdleSlots(): boolean {
    return [...this.#idleSlotLists.values()].some((bucket) => bucket.length > 0);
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

  #takeAllSlots(): readonly WarmSlot[] {
    const allSlots = [...this.#activeSlots, ...[...this.#idleSlotLists.values()].flat()];

    this.#activeSlots.clear();
    this.#idleSlotLists.clear();

    return allSlots;
  }

  async #trackOp<Value>(run: () => Promise<Value>): Promise<Value> {
    const work = run();

    async function awaitWork(): Promise<Value> {
      return await work;
    }

    async function awaitSettled(): Promise<void> {
      await settle({ run: awaitWork });
    }

    const tracked = awaitSettled();

    this.#inFlightOps.add(tracked);

    try {
      return await work;
    } finally {
      this.#inFlightOps.delete(tracked);
    }
  }

  async #tryResetSlot(slot: WarmSlot): Promise<Result.Result<string, unknown>> {
    const { resetSlot } = this.#ports;

    async function runReset(): Promise<string> {
      return await resetSlot({ slot });
    }

    return await settle({ run: runReset });
  }

  async #removeAllSlots(slots: readonly WarmSlot[]): Promise<void> {
    if (slots.length === 0) {
      return;
    }

    const { removeSlot } = this.#ports;

    const removing = Effect.forEach(slots, (slot) => Effect.promise(async () => await removeSlot({ slot })), {
      concurrency: CLOSE_CONCURRENCY,
      discard: true,
    });

    await Effect.runPromise(removing);
  }

  async #startTracked({ image, key, limits, pinnedDeps, projectRoot, settings, tracker, user }: StartTrackedInput): Promise<Option.Option<WarmSlot>> {
    const { removeSlot, startSlot } = this.#ports;

    return await this.#trackOp(async () => {
      const started = await startSlot({ dockerEnv: settings.docker, image, key, memoryBytes: limits.memoryBytes, pinnedDeps, projectRoot, tracker, user });

      if (this.#isStopped()) {
        await removeSlot({ slot: started });

        return Option.none();
      }

      this.#activeSlots.add(started);

      return Option.some(started);
    });
  }

  async #acquireOrStart(input: StartTrackedInput): Promise<Option.Option<WarmSlot>> {
    const reused = this.#takeIdle(input.key);

    if (Option.isSome(reused)) {
      this.#activeSlots.add(reused.value);

      return reused;
    }

    return await this.#startTracked(input);
  }

  async acquire(input: AcquireWarmSlotInput): Promise<Option.Option<WarmSlot>> {
    if (this.#isStopped() || Option.isNone(input.settings.image) || input.limits.cpuSeconds !== undefined) {
      return Option.none();
    }

    const image = input.settings.image.value;
    const user = await this.#ports.readUser({ project: input.projectRoot });

    if (this.#isStopped()) {
      return Option.none();
    }

    const key = buildSlotKey({ gid: user.gid, image, memoryBytes: input.limits.memoryBytes, pinnedDeps: input.pinnedDeps, projectRoot: input.projectRoot, uid: user.uid });

    return await this.#acquireOrStart({ ...input, image, key, user });
  }

  async release({ isReusable, slot }: ReleaseWarmSlotInput): Promise<void> {
    this.#activeSlots.delete(slot);

    await this.#trackOp(async () => {
      if (!isReusable || this.#isStopped()) {
        await this.#ports.removeSlot({ slot });

        return;
      }

      const cleaned = await this.#tryResetSlot(slot);

      if (Result.isFailure(cleaned) || this.#isStopped()) {
        await this.#ports.removeSlot({ slot });

        return;
      }

      this.#reaper.enqueue(cleaned.success);
      this.#putIdle(slot);
    });
  }

  async #removeCurrentSlots(): Promise<void> {
    while (this.#inFlightOps.size > 0 || this.#activeSlots.size > 0 || this.#hasIdleSlots()) {
      const pending = [...this.#inFlightOps];
      const currentSlots = this.#takeAllSlots();
      const awaiting = Effect.forEach(pending, (task) => Effect.promise(async () => await task), { concurrency: CLOSE_CONCURRENCY, discard: true });

      // oxlint-disable-next-line no-await-in-loop -- Loops until every in-flight start/reset and active/idle slot has drained.
      await Effect.runPromise(awaiting);
      // oxlint-disable-next-line no-await-in-loop -- Removes any slots present in this pass before rechecking for late arrivals.
      await this.#removeAllSlots(currentSlots);
    }

    await this.#reaper.drain();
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
 * or fails cleanup removes its slot instead of reusing it. Closing waits for all in-flight starts/resets, drains
 * background trash, and removes every slot.
 */
export function createWarmContainerPool({ ports = DEFAULT_PORTS, signal }: CreateWarmContainerPoolInput): WarmContainerPool {
  const pool = new WarmPoolState({ ports, signal });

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
