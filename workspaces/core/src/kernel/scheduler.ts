import { Deferred, Effect, Fiber, Ref, Semaphore } from "effect";
import { QueryClosedError, QueryExpiredError } from "./errors.ts";

export type Suspend = <A, E, R>(
  child: Effect.Effect<A, E, R>,
) => Effect.Effect<A, E | QueryExpiredError, R>;

type Slot = { active: boolean; pending: number; finished: boolean };

// A sibling can start another read while the last child waits for the parent slot.
function reclaim(slot: Ref.Ref<Slot>, permits: Semaphore.Semaphore) {
  return Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const state = yield* Ref.get(slot);
      if (state.active || state.finished || state.pending) return;
      yield* restore(permits.take(1));
      const claimed = yield* Ref.modify(slot, (current) => {
        const active = !current.finished && current.pending === 0;
        return [active, { ...current, active }];
      });
      if (!claimed) yield* permits.release(1);
    }),
  );
}

function makeSlot(permits: Semaphore.Semaphore) {
  return Effect.gen(function* () {
    const slot = yield* Ref.make<Slot>({ active: true, pending: 0, finished: false });
    const resuming = yield* Semaphore.make(1);
    const pause = Ref.modify(slot, (state) => [
      state,
      state.finished ? state : { ...state, active: false, pending: state.pending + 1 },
    ]).pipe(
      Effect.flatMap((previous) => {
        if (previous.finished)
          return Effect.fail(new QueryExpiredError({ message: "Query reader has expired" }));
        return previous.active ? Effect.asVoid(permits.release(1)) : Effect.void;
      }),
    );

    const suspend: Suspend = (child) =>
      Effect.acquireUseRelease(
        pause,
        () => child,
        () =>
          Effect.gen(function* () {
            const state = yield* Ref.updateAndGet(slot, (s) => ({ ...s, pending: s.pending - 1 }));
            if (!state.pending) {
              yield* Effect.interruptible(resuming.withPermit(reclaim(slot, permits)));
            }
          }),
      );
    const finish = Ref.getAndSet(slot, { active: false, pending: 0, finished: true }).pipe(
      Effect.flatMap((state) => (state.active ? Effect.asVoid(permits.release(1)) : Effect.void)),
    );
    return { slot, suspend, finish };
  });
}

export class Scheduler {
  private readonly runs = new Set<Deferred.Deferred<void>>();
  private closed = false;

  constructor(private readonly permits: Semaphore.Semaphore) {}

  track<A, E, R>(work: Effect.Effect<A, E, R>) {
    const enter = Effect.flatMap(Deferred.make<void>(), (done) => {
      if (this.closed)
        return Effect.fail(new QueryClosedError({ message: "Query runtime is closed" }));
      this.runs.add(done);
      return Effect.succeed(done);
    });
    return Effect.acquireUseRelease(
      enter,
      () => work,
      (done) => {
        this.runs.delete(done);
        return Effect.asVoid(Deferred.succeed(done, undefined));
      },
    );
  }

  close() {
    return Effect.suspend(() => {
      this.closed = true;
      return Effect.forEach([...this.runs], Deferred.await, { discard: true });
    });
  }

  evaluate<A, E, R>(work: (suspend: Suspend) => Effect.Effect<A, E, R>) {
    const permits = this.permits;
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const { slot, suspend, finish } = yield* makeSlot(permits);
        yield* restore(permits.take(1));
        const evaluate = Effect.gen(function* () {
          const value = yield* work(suspend);
          if ((yield* Ref.get(slot)).pending) {
            return yield* new QueryExpiredError({
              message: "Query returned with outstanding reads",
            });
          }
          return value;
        });
        const fiber = yield* Effect.forkChild(evaluate);
        return yield* restore(Fiber.join(fiber)).pipe(
          Effect.onInterrupt(() => Fiber.interrupt(fiber)),
          Effect.ensuring(finish),
        );
      }),
    );
  }
}
