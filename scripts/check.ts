import * as BunServices from "@effect/platform-bun/BunServices";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import { Deferred, Effect, FileSystem, type Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { ok } from "node:assert";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { graph, publicProfile, type Command, type Profile, type Step } from "./check-graph.ts";
import { capture, changedSince } from "../workspaces/core/src/snapshot/index.ts";
import { profile as factory } from "./check-profile.ts";
import {
  decodeJUnit,
  loadTimings,
  obligations,
  readReceipts,
  reconcile,
  record,
  saveTimings,
  VerificationError,
} from "./check-receipt.ts";

const launch = Effect.fn("check.launch")(function* ([program, ...args]: Command, fastIO = false) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const code = yield* spawner.exitCode(
    ChildProcess.make(program, args, {
      extendEnv: true,
      env: { TENET_TEST_NO_FSYNC: fastIO ? "1" : undefined },
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  if (code !== 0) return yield* new VerificationError({ message: program + " exited " + code });
});

const execute = Effect.fn("check.execute")(function* (
  step: Step<string>,
  timings: Readonly<Record<string, number>>,
  observed: Record<string, number>,
) {
  if (!("files" in step)) {
    yield* launch(step.argv);
    return step.selected;
  }
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "tenet-tests-" });
  const output = join(directory, "junit.xml");
  const flags = ["--reporter=junit", "--reporter-outfile=" + output];
  if ((step.workers ?? 1) > 1 && step.files.length > 1 && step.files.some((f) => f in timings)) {
    const hint = join(directory, "timings.json");
    yield* fs.writeFileString(hint, JSON.stringify({ version: 1, files: timings }));
    flags.push("--timings=" + hint);
  }
  yield* launch([...step.argv, ...flags], !step.durable);
  const xml = yield* fs.readFileString(output);
  const result = yield* Effect.try({
    try: () => decodeJUnit(xml),
    catch: (error) => new VerificationError({ message: step.id + ": " + String(error) }),
  });
  Object.assign(observed, result.timings);
  return result.completed;
});

type Work = Step<string> & { expected: ReturnType<typeof obligations>[number] };

const priority: Readonly<Record<string, number>> = {
  build: 100,
  "core-b": 90,
  "core-a": 85,
  "pi-review": 90,
  "pi-cli": 85,
  "pi-history": 75,
  "core-storage": 70,
  typecheck: 60,
  verification: 30,
};

const byPriority = (a: Step<string>, b: Step<string>) =>
  (priority[b.id] ?? 0) - (priority[a.id] ?? 0);

const stepCost = (step: Step<string>, permits: number) =>
  Math.min("files" in step ? Math.min(step.workers ?? 1, step.files.length) : 1, permits);

export function defaultPermits(
  ci = Boolean(process.env.CI),
  cpus = availableParallelism(),
): number {
  return ci ? 4 : Math.min(10, Math.max(4, Math.floor(cpus * 0.55)));
}

function unlockDependents<A extends Step<string>>(step: A, waiting: Set<A>, queue: A[]) {
  let added = false;
  for (const item of waiting) {
    if (item.after === step.id) {
      waiting.delete(item);
      queue.push(item);
      added = true;
    }
  }
  if (added) queue.sort(byPriority);
}

export function schedule<A extends Step<string>, E, R>(
  steps: readonly A[],
  perform: (step: A) => Effect.Effect<boolean, E, R>,
  permits = defaultPermits(),
) {
  return Effect.gen(function* () {
    const queue = steps.filter((step) => step.after === undefined).sort(byPriority);
    const waiting = new Set(steps.filter((step) => step.after !== undefined));
    let available = permits;
    let running = 0;
    const done = yield* Deferred.make<void, E>();

    const dispatch = (): Effect.Effect<void, never, R | Scope.Scope> =>
      Effect.gen(function* () {
        let index = queue.findIndex((step) => stepCost(step, permits) <= available);
        while (index !== -1) {
          const [step] = queue.splice(index, 1);
          if (!step) break;
          const cost = stepCost(step, permits);
          available -= cost;
          running += 1;
          yield* perform(step).pipe(
            Effect.matchCauseEffect({
              onFailure: (cause) => Deferred.failCause(done, cause),
              onSuccess: (passed) =>
                Effect.gen(function* () {
                  available += cost;
                  running -= 1;
                  if (passed) unlockDependents(step, waiting, queue);
                  yield* dispatch();
                }),
            }),
            Effect.forkScoped,
          );
          index = queue.findIndex((item) => stepCost(item, permits) <= available);
        }
        if (running === 0 && !queue.some((step) => stepCost(step, permits) <= available)) {
          yield* Deferred.succeed(done, undefined);
        }
      });

    yield* dispatch();
    yield* Deferred.await(done);
  }).pipe(Effect.scoped);
}

const run = Effect.fn("check.run")(function* (work: Work[], directory: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(directory, { recursive: true });
  const timings = loadTimings();
  const observed: Record<string, number> = {};
  const perform = Effect.fnUntraced(function* (step: Work) {
    const started = performance.now();
    const completed = yield* Effect.scoped(execute(step, timings, observed)).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          console.error(error.message);
          return [];
        }),
      ),
    );
    const result = yield* record({ expected: step.expected, directory, started, completed });
    return result.outcome === "passed";
  });
  yield* schedule(work, perform);
  saveTimings(observed);
});

type Verification = {
  profile: string;
  graph: (paths: readonly string[]) => Step<string>[];
  job?: string;
  directory?: string;
  reconcileOnly?: boolean;
};

const verify = Effect.fn("check.verify")(function* (options: Verification) {
  const { profile, job } = options;
  const revision = yield* capture(".", null);
  const steps = options.graph(revision.head.glob("**/*"));
  const plan = obligations({ tree: revision.head.id, profile, steps });
  const work = steps
    .map((step, i) => {
      const expected = plan[i];
      ok(expected);
      return { ...step, expected };
    })
    .filter((step) => !job || step.job === job);
  ok(work.length, "Unknown job " + job);
  const fs = yield* FileSystem.FileSystem;
  const directory =
    options.directory ?? (yield* fs.makeTempDirectoryScoped({ prefix: "tenet-check-" }));
  if (!options.reconcileOnly) yield* run(work, directory);
  if (yield* changedSince(revision))
    return yield* new VerificationError({ message: "Checkout changed during verification" });
  const receipts = yield* readReceipts(directory);
  reconcile(
    work.map((item) => item.expected),
    receipts,
  );
  console.log("Verified", profile, receipts.length, "guarantees");
});

export function runVerification(options: Verification) {
  BunRuntime.runMain(verify(options).pipe(Effect.scoped, Effect.provide(BunServices.layer)));
}

function request(args: string[]) {
  const [mode, value, output] = args;
  const usage = "Use mise run check (or CI-only --job NAME DIRECTORY / --reconcile DIRECTORY)";
  if (mode === "--job") {
    ok(value && output && args.length === 3, usage);
    return { job: value, directory: output };
  }
  if (mode === "--reconcile") {
    ok(value && args.length === 2, usage);
    return { reconcileOnly: true, directory: value };
  }
  ok(!args.length, usage);
  return {};
}

if (import.meta.main) {
  const profile: Profile = factory ?? publicProfile;
  runVerification({
    profile: profile.name + "/check",
    graph: (paths) => graph(paths, profile),
    ...request(process.argv.slice(2)),
  });
}
