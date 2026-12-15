import { Effect, Schedule } from "effect";
import { execError } from "./errors.ts";
import type { Limits } from "./model.ts";
import { type Monitor, runProcess } from "./process.ts";

const inspect = Effect.fnUntraced(function* (argv: [string, ...string[]]) {
  const env = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  const result = yield* runProcess({ argv, env, cwd: "/" }, { ms: 1000, bytes: 1024 ** 2 }).pipe(
    Effect.mapError(execError),
  );
  if (result.code || result.truncated || !result.stdout.trim()) {
    return yield* execError(`Accounting unavailable: ${result.stderr}`);
  }
  return result.stdout.trim();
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
export function sampleScratch(read: Effect.Effect<string, ReturnType<typeof execError>>) {
  return read.pipe(
    Effect.retry({
      while: (error) => error.message.includes("No such file or directory"),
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
