import { Clock, Context, Effect, Fiber, Option, Schedule, Schema } from "effect";
import {
  execError,
  SandboxDeadlineError,
  SandboxExecError,
  SandboxTimeoutError,
} from "./errors.ts";
import { type Invocation, type Limits, Result } from "./model.ts";

export const ProbeDeadline = Context.Reference<number>("tenet/sandbox/DeadlineMs", {
  defaultValue: () => Infinity,
});
type Budget = Pick<Limits, "ms" | "bytes">;
export type Monitor = (
  pid: number,
) => Effect.Effect<never, SandboxExecError | SandboxDeadlineError>;

export const remainingProbeTime = Effect.gen(function* () {
  const remaining = Math.floor((yield* ProbeDeadline) - (yield* Clock.currentTimeMillis));
  if (!(remaining > 0)) return yield* new SandboxDeadlineError({});
  return remaining;
});

const collect = Effect.fnUntraced(function* (
  stream: ReadableStream<Uint8Array>,
  remaining: number,
) {
  const reader = yield* Effect.acquireRelease(
    Effect.try({ try: () => stream.getReader(), catch: execError }),
    (handle) =>
      Effect.tryPromise({ try: () => handle.cancel(), catch: execError }).pipe(
        Effect.catch((error) => Effect.logError(error)),
      ),
  );
  const parts: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const chunk = yield* Effect.tryPromise({ try: () => reader.read(), catch: execError });
    if (chunk.done) break;
    const count = Math.min(chunk.value.length, remaining);
    total += chunk.value.length;
    if (count) parts.push(chunk.value.slice(0, count));
    remaining -= count;
  }
  const bytes = new Uint8Array(Buffer.concat(parts));
  return { bytes, total, truncated: total > bytes.length };
});

function spawn({ argv, cwd, env }: Invocation) {
  return Effect.try({
    try: () =>
      Bun.spawn([...argv], {
        cwd,
        env,
        detached: true,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      }),
    catch: execError,
  });
}

function exited(child: Bun.Subprocess) {
  return Effect.tryPromise({ try: () => child.exited, catch: execError });
}

function sendSignal(send: () => void) {
  return Effect.try({
    try: send,
    catch: (cause) => cause,
  }).pipe(
    Effect.as("sent"),
    Effect.catch((cause) => {
      const code = cause instanceof Error && "code" in cause ? cause.code : undefined;
      if (code === "ESRCH") return Effect.succeed("gone");
      if (code === "EPERM") return Effect.succeed("denied");
      return Effect.fail(execError(cause));
    }),
  );
}

function signalGroup(pid: number, signal: NodeJS.Signals | 0) {
  return sendSignal(() => process.kill(-pid, signal));
}

const terminate = Effect.fnUntraced(function* (child: Bun.Subprocess) {
  const state = yield* signalGroup(child.pid, "SIGTERM");
  if (state === "sent") yield* Effect.sleep(60);
  if (state !== "gone") {
    const killed = yield* signalGroup(child.pid, "SIGKILL");
    if (killed === "denied" && child.exitCode === null && child.signalCode === null) {
      const leader = yield* sendSignal(() => child.kill("SIGKILL"));
      if (leader === "denied") return yield* execError("EPERM stopping sandbox process");
    }
  }
  yield* exited(child);
  if (state === "gone") return;
  const verify = Effect.gen(function* () {
    const status = yield* signalGroup(child.pid, 0);
    if (status === "denied") return yield* execError("EPERM verifying sandbox process group");
    if (status !== "gone") return yield* execError("Process group did not exit after SIGKILL");
  });
  yield* verify.pipe(Effect.retry({ schedule: Schedule.spaced(10), times: 100 }));
});

const wait = Effect.fnUntraced(function* (child: Bun.Subprocess, ms: number, monitor?: Monitor) {
  const leader = exited(child);
  const guarded = monitor ? Effect.raceFirst(leader, monitor(child.pid)) : leader;
  const outcome = yield* guarded.pipe(
    Effect.timeoutOption(ms),
    Effect.catchTag("SandboxDeadlineError", () => Effect.succeed(Option.none())),
  );
  if (Option.isSome(outcome) && child.signalCode !== null) {
    return yield* execError(`Process killed by ${child.signalCode}`);
  }
  return outcome;
});

const encode = Schema.encodeEffect(Result);

export function runProcess(invocation: Invocation, limits: Budget, monitor?: Monitor) {
  // Readers must drain while the leader runs and outlive the group that holds the pipes.
  return Effect.scopedWith((readers) =>
    Effect.gen(function* () {
      const remaining = yield* remainingProbeTime;
      const ms = Math.min(limits.ms, remaining);
      const { outcome, out, err } = yield* Effect.scoped(
        Effect.gen(function* () {
          const child = yield* Effect.acquireRelease(spawn(invocation), (proc) =>
            terminate(proc).pipe(Effect.orDie),
          );
          const out = yield* Effect.forkIn(
            Effect.scoped(collect(child.stdout, limits.bytes)),
            readers,
          );
          const err = yield* Effect.forkIn(
            Effect.scoped(collect(child.stderr, limits.bytes)),
            readers,
          );
          const outcome = yield* wait(child, ms, monitor);
          return { outcome, out, err };
        }),
      );
      const stdout = yield* Fiber.join(out);
      const stderr = yield* Fiber.join(err);
      const output = { stdout, stderr };
      if (Option.isNone(outcome)) {
        if (remaining <= limits.ms) return yield* new SandboxDeadlineError({ output });
        return yield* new SandboxTimeoutError({
          message: `Timed out after ${ms} ms`,
          ...output,
        });
      }
      return yield* encode({ end: "exit", code: outcome.value, ...output }).pipe(
        Effect.mapError(execError),
      );
    }),
  ).pipe(
    Effect.catchDefect((cause) =>
      cause instanceof SandboxExecError ? Effect.fail(cause) : Effect.die(cause),
    ),
  );
}
