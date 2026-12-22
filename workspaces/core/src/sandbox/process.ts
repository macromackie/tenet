import { Clock, Context, Effect, Fiber, Option, Schedule, Schema } from "effect";
import {
  execError,
  SandboxDeadlineError,
  SandboxExecError,
  SandboxTimeoutError,
} from "./errors.ts";
import { type Invocation, type Limits, type Timeout, type Phase, Result } from "./model.ts";

export const ProbeDeadline = Context.Reference<number>("tenet/sandbox/DeadlineMs", {
  defaultValue: () => Infinity,
});
type Budget = Pick<Limits, "ms" | "bytes"> & { stdoutBytes?: number };
export type ProcessError = SandboxExecError | SandboxDeadlineError | SandboxTimeoutError;
export type Monitor = (pid: number) => Effect.Effect<void, ProcessError>;

function timing(phase: Phase, budgetMs: number, remaining: number): Timeout {
  const remainingMs = Number.isFinite(remaining) ? Math.max(0, remaining) : null;
  return { phase, reason: remaining <= budgetMs ? "deadline" : phase, budgetMs, remainingMs };
}

export const remainingFor = Effect.fnUntraced(function* (phase: Phase) {
  const remaining = Math.floor((yield* ProbeDeadline) - (yield* Clock.currentTimeMillis));
  if (!(remaining > 0)) return yield* new SandboxDeadlineError({ timeout: timing(phase, 0, 0) });
  return remaining;
});
export const remainingProbeTime = remainingFor("staging");

export function withinDeadline<A, E, R>(phase: Phase, task: Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const duration = yield* remainingFor(phase);
    if (!Number.isFinite(duration)) return yield* task;
    const timeout = timing(phase, duration, duration);
    const value = yield* task.pipe(
      Effect.timeoutOrElse({
        duration,
        orElse: () => Effect.fail(new SandboxDeadlineError({ timeout })),
      }),
    );
    if ((yield* Clock.currentTimeMillis) >= (yield* ProbeDeadline))
      return yield* new SandboxDeadlineError({ timeout });
    return value;
  });
}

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

// Finish every started accounting sample, even if the leader exits first.
const monitored = Effect.fnUntraced(function* (child: Bun.Subprocess, sample: Monitor) {
  const leader = yield* Effect.forkChild(exited(child));
  while (true) {
    yield* sample(child.pid);
    const status = yield* Fiber.join(leader).pipe(Effect.timeoutOption(50));
    if (Option.isSome(status)) return status.value;
  }
});

const wait = Effect.fnUntraced(function* (child: Bun.Subprocess, ms: number, monitor?: Monitor) {
  const guarded = monitor ? monitored(child, monitor) : exited(child);
  const outcome = yield* guarded.pipe(Effect.timeoutOption(ms));
  if (Option.isSome(outcome) && child.signalCode !== null)
    return yield* execError(`Process killed by ${child.signalCode}`);
  return outcome;
});

const encode = Schema.encodeEffect(Result);

function timedOut(
  timeout: Timeout,
  output: Pick<Result, "stdout" | "stderr">,
  commandOutput: boolean,
) {
  if (timeout.reason === "deadline")
    return new SandboxDeadlineError(commandOutput ? { timeout, output } : { timeout });
  const message = timeout.phase + " timed out after " + timeout.budgetMs + " ms";
  return new SandboxTimeoutError({ message, timeout, commandOutput, ...output });
}

export function runProcess(
  invocation: Invocation,
  limits: Budget,
  monitor?: Monitor,
  phase: Phase = "execution",
) {
  // Readers must drain while the leader runs and outlive the group that holds the pipes.
  return Effect.scopedWith((readers) =>
    Effect.gen(function* () {
      const remaining = yield* remainingFor(phase);
      const ms = Math.min(limits.ms, remaining);
      const end = (yield* Clock.currentTimeMillis) + ms;
      const { outcome, out, err } = yield* Effect.scoped(
        Effect.gen(function* () {
          const child = yield* Effect.acquireRelease(spawn(invocation), (proc) =>
            terminate(proc).pipe(Effect.orDie),
          );
          const read = (stream: ReadableStream<Uint8Array>, cap = limits.bytes) =>
            Effect.forkIn(Effect.scoped(collect(stream, cap)), readers);
          const out = yield* read(child.stdout, limits.stdoutBytes);
          const err = yield* read(child.stderr);
          const left = end - (yield* Clock.currentTimeMillis);
          const outcome = left > 0 ? yield* Effect.result(wait(child, left, monitor)) : null;
          return { outcome, out, err };
        }),
      );
      const output = { stdout: yield* Fiber.join(out), stderr: yield* Fiber.join(err) };
      if (outcome?._tag === "Failure") {
        const error = outcome.failure;
        if (error instanceof SandboxExecError || !error.timeout) return yield* error;
        return yield* timedOut(error.timeout, output, phase === "execution");
      }
      if (!outcome || Option.isNone(outcome.success)) {
        const stage = !outcome && phase === "execution" ? "launch" : phase;
        return yield* timedOut(timing(stage, ms, remaining), output, phase === "execution");
      }
      return yield* encode({ end: "exit", code: outcome.success.value, ...output }).pipe(
        Effect.mapError(execError),
      );
    }),
  ).pipe(
    Effect.catchDefect((cause) =>
      cause instanceof SandboxExecError ? Effect.fail(cause) : Effect.die(cause),
    ),
  );
}
