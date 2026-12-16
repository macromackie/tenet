import { Effect, Schedule } from "effect";
import { execError, SandboxDeadlineError, SandboxExecError } from "./errors.ts";
import type { Limits } from "./model.ts";
import { type Monitor, runProcess } from "./process.ts";

// With LC_ALL=C, du reports vanished paths only through stderr.
export function accountingError(stderr: string) {
  const message = "Accounting unavailable: " + stderr;
  return stderr.includes("No such file or directory")
    ? new SandboxExecError({ message, code: "ENOENT" })
    : execError(message);
}

const inspect = Effect.fnUntraced(function* (argv: [string, ...string[]]) {
  const env = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  const result = yield* runProcess({ argv, env, cwd: "/" }, { ms: 1000, bytes: 1024 ** 2 }).pipe(
    Effect.mapError((error) =>
      error instanceof SandboxDeadlineError ? new SandboxDeadlineError({}) : execError(error),
    ),
  );
  if (
    result.code ||
    result.stdout.truncated ||
    result.stderr.truncated ||
    !new TextDecoder().decode(result.stdout.bytes).trim()
  ) {
    return yield* accountingError(new TextDecoder().decode(result.stderr.bytes));
  }
  return new TextDecoder().decode(result.stdout.bytes).trim();
});

const usage = Effect.fnUntraced(function* (pid: number) {
  const stdout = yield* inspect(["/bin/ps", "-axo", "pgid=,rss="]);
  let processes = 0;
  let memory = 0;
  for (const line of stdout.split("\n")) {
    const [group, rss] = line.trim().split(/\s+/u);
    if (Number(group) !== pid) continue;
    processes++;
    memory += Number(rss) * 1024;
  }
  if (!Number.isFinite(memory)) return yield* execError("Invalid process accounting");
  return { processes, memory };
});

// A compiler can remove a temporary file between du's directory read and stat.
// Require a complete sample on retry. Never treat a partial total as a pass.
export function sampleScratch(
  read: Effect.Effect<string, ReturnType<typeof execError> | SandboxDeadlineError>,
) {
  return read.pipe(
    Effect.retry({
      while: (error) => error._tag === "SandboxExecError" && error.code === "ENOENT",
      schedule: Schedule.recurs(2),
    }),
  );
}
const size = Effect.fnUntraced(function* (root: string) {
  const stdout = yield* sampleScratch(inspect(["/usr/bin/du", "-sk", root]));
  const bytes = Number.parseInt(stdout, 10) * 1024;
  if (!Number.isFinite(bytes)) return yield* execError("Scratch accounting unavailable");
  return bytes;
});

export const checkAccounting = Effect.fnUntraced(function* (root: string) {
  yield* usage(process.pid);
  yield* size(root);
});

export const monitor = Effect.fnUntraced(function* (root: string, limits: Limits) {
  const baseline = yield* size(root);
  const watch: Monitor = (pid) =>
    Effect.gen(function* () {
      const { processes, memory } = yield* usage(pid);
      if (processes > limits.processes || memory > limits.memory) {
        return yield* execError("Process or memory limit exceeded");
      }
      if ((yield* size(root)) > baseline + limits.scratch) {
        return yield* execError("Scratch limit exceeded");
      }
      yield* Effect.sleep(50);
    }).pipe(Effect.forever);
  return watch;
});
