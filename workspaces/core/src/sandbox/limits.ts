import { Effect, Schedule } from "effect";
import { singleFlight } from "./cache.ts";
import { execError, SandboxTimeoutError, SandboxExecError } from "./errors.ts";
import type { Limits } from "./model.ts";
import {
  type Monitor,
  type ProcessError,
  ProbeDeadline,
  remainingFor,
  runProcess,
} from "./process.ts";

// With LC_ALL=C, du reports vanished paths only through stderr.
export function accountingError(stderr: string) {
  const message = "Accounting unavailable: " + stderr;
  return stderr.includes("No such file or directory")
    ? new SandboxExecError({ message, code: "ENOENT" })
    : execError(message);
}

const inspect = Effect.fnUntraced(function* (argv: [string, ...string[]]) {
  const env = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  const result = yield* runProcess(
    { argv, env, cwd: "/" },
    { ms: 1000, bytes: 1024 ** 2 },
    undefined,
    "accounting",
  );
  const stdout = new TextDecoder().decode(result.stdout.bytes).trim();
  if (result.code || result.stdout.truncated || result.stderr.truncated || !stdout) {
    return yield* accountingError(new TextDecoder().decode(result.stderr.bytes));
  }
  return stdout;
});

function transient(error: ProcessError) {
  if (error instanceof SandboxTimeoutError) return error.timeout?.reason === "accounting";
  if (!(error instanceof SandboxExecError)) return false;
  const cause = error.cause;
  return (
    error.code === "ENOENT" ||
    (cause instanceof Error && "code" in cause && cause.code === "EAGAIN")
  );
}

// Retry only complete reads. A vanished compiler temporary invalidates du's
// entire sample, and each new attempt still has the original absolute deadline.
export function sampleScratch(read: Effect.Effect<string, ProcessError>) {
  return Effect.andThen(remainingFor("accounting"), read).pipe(
    Effect.retry({
      while: transient,
      schedule: Schedule.recurs(2),
    }),
  );
}

const processTable = Effect.gen(function* () {
  const stdout = yield* sampleScratch(inspect(["/bin/ps", "-axo", "pgid=,rss="]));
  const groups = new Map<number, { processes: number; memory: number }>();
  for (const line of stdout.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s*$/u.exec(line);
    if (!match) return yield* execError("Invalid process accounting");
    const group = groups.getOrInsertComputed(Number(match[1]), () => ({ processes: 0, memory: 0 }));
    group.processes++;
    group.memory += Number(match[2]) * 1024;
    if (!Number.isSafeInteger(group.memory)) return yield* execError("Invalid memory accounting");
  }
  return groups;
});

export function processSamples() {
  const share = singleFlight<Effect.Success<typeof processTable>, ProcessError>("pending");
  let generation = 0;
  return Effect.gen(function* () {
    const key = [yield* ProbeDeadline, generation].join("/");
    return yield* share(
      key,
      Effect.gen(function* () {
        // Join simultaneous monitors only before ps starts collecting the table.
        yield* Effect.yieldNow;
        generation++;
        return yield* processTable;
      }),
    );
  });
}

const size = Effect.fnUntraced(function* (root: string) {
  const stdout = yield* sampleScratch(inspect(["/usr/bin/du", "-sk", root]));
  const bytes = Number(/^(\d+)\s/u.exec(stdout)?.[1]) * 1024;
  if (!Number.isSafeInteger(bytes)) return yield* execError("Scratch accounting unavailable");
  return bytes;
});

export const checkAccounting = Effect.fnUntraced(function* (
  root: string,
  table: typeof processTable,
) {
  yield* table;
  yield* size(root);
});

export const monitor = Effect.fnUntraced(function* (
  root: string,
  limits: Limits,
  table: typeof processTable = processTable,
) {
  const baseline = yield* size(root);
  let rss = 0,
    count = 0,
    disk = 0;
  const watch: Monitor = (pid) =>
    Effect.gen(function* () {
      const sample = (yield* table).get(pid);
      rss = Math.max(rss, sample?.memory ?? 0);
      count = Math.max(count, sample?.processes ?? 0);
      if (count > limits.processes || rss > limits.memory)
        return yield* execError("Process or memory limit exceeded");
      disk = Math.max(disk, (yield* size(root)) - baseline);
      yield* Effect.annotateCurrentSpan({
        peak_rss_bytes: rss,
        peak_processes: count,
        peak_scratch_bytes: disk,
      });
      if (disk > limits.scratch) return yield* execError("Scratch limit exceeded");
    });
  return watch;
});
