import { Cause, Clock, Effect, Exit, Metric } from "effect";
import {
  SandboxDeadlineError,
  SandboxTimeoutError,
  SandboxUnavailableError,
  type SandboxError,
} from "./errors.ts";

const backends = new Map([
  ["linux", "bubblewrap"],
  ["darwin", "seatbelt"],
]);
const backend = backends.get(process.platform) ?? "unsupported";

const duration = Metric.histogram("tenet.sandbox.duration.ms", {
  boundaries: [1, 10, 50, 100, 500, 1000, 5000, 30000],
});

type Operation = "execute" | "materialize" | "probe";

function exitCode(value: unknown) {
  if (value && typeof value === "object" && "code" in value && typeof value.code === "number")
    return value.code;
  return null;
}

function timeout(error: unknown) {
  return (
    error instanceof SandboxDeadlineError ||
    error instanceof SandboxTimeoutError ||
    (error instanceof SandboxUnavailableError && error.cause instanceof SandboxTimeoutError)
  );
}

function attributes(operation: Operation, exit: Exit.Exit<unknown, SandboxError>) {
  const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
  const value = Exit.isSuccess(exit) ? exit.value : error;
  const unavailable = error instanceof SandboxUnavailableError;
  let isolation = "isolated";
  if (error instanceof SandboxDeadlineError) isolation = "expired";
  else if (operation === "materialize") isolation = "staging";
  else if (unavailable || (operation === "probe" && Exit.isFailure(exit)))
    isolation = "unavailable";
  const budget =
    error instanceof SandboxTimeoutError || error instanceof SandboxDeadlineError
      ? error.timeout
      : undefined;
  return { ...budget, backend, exit_code: exitCode(value), timed_out: timeout(error), isolation };
}

export function observe(operation: Operation) {
  return <A, E extends SandboxError, R>(work: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const start = yield* Clock.currentTimeNanos;
      return yield* work.pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const elapsed = Number((yield* Clock.currentTimeNanos) - start) / 1e6;
            const fields = { ...attributes(operation, exit), duration_ms: elapsed };
            yield* Effect.annotateCurrentSpan(fields);
            yield* Metric.update(Metric.withAttributes(duration, { operation, backend }), elapsed);
            yield* Effect.logDebug("Sandbox operation completed", { operation, ...fields });
          }),
        ),
      );
    });
}
