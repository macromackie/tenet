import { Deferred, Effect, Exit } from "effect";
import type { SandboxError } from "./errors.ts";

type Completion<A> = Exit.Exit<A, SandboxError>;

export function singleFlight<A>(retain: "snapshot" | "pending" = "snapshot") {
  const flights = new Map<string, Deferred.Deferred<Completion<A>>>();
  return function get(
    key: string,
    acquire: Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const previous = flights.get(key);
        if (previous) {
          const exit = yield* restore(Deferred.await(previous));
          // The waiter still owns its request when the first caller is cancelled.
          if (Exit.hasInterrupts(exit)) return yield* restore(get(key, acquire));
          return yield* exit;
        }
        const gate = Deferred.makeUnsafe<Completion<A>>();
        flights.set(key, gate);
        const exit = yield* Effect.exit(restore(acquire));
        if (retain === "pending" || Exit.hasInterrupts(exit) || Exit.hasDies(exit))
          flights.delete(key);
        yield* Deferred.succeed(gate, exit);
        return yield* exit;
      }),
    );
  };
}
