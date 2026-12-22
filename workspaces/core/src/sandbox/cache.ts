import { Deferred, Effect, Exit, type Scope } from "effect";
import type { SandboxError } from "./errors.ts";

type Completion<A, E> = Exit.Exit<A, E>;

export function singleFlight<A, E extends SandboxError = SandboxError>(
  retain: "snapshot" | "pending" | "success" = "snapshot",
) {
  const flights = new Map<string, Deferred.Deferred<Completion<A, E>>>();
  return function get(key: string, acquire: Effect.Effect<A, E>): Effect.Effect<A, E> {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const previous = flights.get(key);
        if (previous) {
          const exit = yield* restore(Deferred.await(previous));
          // The waiter still owns its request when the first caller is cancelled.
          if (Exit.hasInterrupts(exit)) return yield* restore(get(key, acquire));
          return yield* exit;
        }
        const gate = Deferred.makeUnsafe<Completion<A, E>>();
        flights.set(key, gate);
        const exit = yield* Effect.exit(restore(acquire));
        if (
          retain === "pending" ||
          (retain === "success" && Exit.isFailure(exit)) ||
          Exit.hasInterrupts(exit) ||
          Exit.hasDies(exit)
        )
          flights.delete(key);
        yield* Deferred.succeed(gate, exit);
        return yield* exit;
      }),
    );
  };
}

// Installation content belongs to the check. A cancelled prepare only drops its own wait.
export function scopedFlight<A>(scope: Scope.Scope) {
  const flights = new Map<string, Deferred.Deferred<A, SandboxError>>();
  return (key: string, acquire: Effect.Effect<A, SandboxError>) =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const candidate = yield* Deferred.make<A, SandboxError>();
        const prior = flights.get(key);
        if (prior) return yield* restore(Deferred.await(prior));
        flights.set(key, candidate);
        const task = restore(acquire).pipe(Effect.onExit((exit) => Deferred.done(candidate, exit)));
        const start = yield* Effect.exit(Effect.forkIn(task, scope, { startImmediately: true }));
        if (Exit.isFailure(start)) yield* Deferred.done(candidate, Exit.failCause(start.cause));
        return yield* restore(Deferred.await(candidate));
      }),
    );
}
