import * as BunServices from "@effect/platform-bun/BunServices";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import { Effect, FileSystem, Semaphore } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { ok } from "node:assert";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import {
  graph,
  jobs,
  publicProfile,
  type Command,
  type Profile,
  type Step,
} from "./check-graph.ts";
import { capture, changedSince, type Revision } from "../workspaces/core/src/snapshot/index.ts";
import { profile as factory } from "./check-profile.ts";
import {
  completedTests,
  obligations,
  readReceipts,
  reconcile,
  record,
  VerificationError,
} from "./check-receipt.ts";

const profile: Profile = factory ?? publicProfile;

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

const execute = Effect.fn("check.execute")(function* (step: Step) {
  if (!("files" in step)) {
    yield* launch(step.argv);
    return step.selected;
  }
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "tenet-tests-" });
  const output = join(directory, "junit.xml");
  yield* launch([...step.argv, "--reporter=junit", "--reporter-outfile=" + output], !step.durable);
  const xml = yield* fs.readFileString(output);
  return yield* Effect.try({
    try: () => completedTests(xml),
    catch: (error) => new VerificationError({ message: step.id + ": " + String(error) }),
  });
});

type Work = Step & { expected: ReturnType<typeof obligations>[number] };

const critical = new Set(["evals-warm", "core-c", "core-d", "site", "web"]);

export function schedule<A extends Step, E, R>(
  steps: readonly A[],
  perform: (step: A) => Effect.Effect<boolean, E, R>,
  permits = process.env.CI ? 4 : Math.min(6, Math.max(2, Math.floor(availableParallelism() / 2))),
) {
  return Effect.gen(function* () {
    const pool = yield* Semaphore.make(permits);
    const run = (step: A) => {
      const cost = "files" in step ? Math.min(step.workers ?? 1, step.files.length) : 1;
      return perform(step).pipe(pool.withPermits(Math.min(cost, permits)));
    };

    // No other worker may compete with the standalone latency samples.
    const pending = new Set(steps);
    for (const id of ["build", "standalone"]) {
      const step = steps.find((item) => item.id === id);
      if (step) {
        pending.delete(step);
        if (!(yield* run(step)) && id === "build") return;
      }
    }

    const ready = [...pending].filter((s) => !s.after);
    ready.sort((a, b) => Number(critical.has(b.id)) - Number(critical.has(a.id)));
    const dependents = [...pending].filter((s) => s.after);
    const options = { concurrency: permits, discard: true } as const;
    yield* Effect.forEach(
      ready,
      (step) =>
        Effect.gen(function* () {
          const passed = yield* run(step);
          if (passed && step.id === "site") yield* Effect.forEach(dependents, run, options);
        }),
      options,
    );
  }).pipe(Effect.scoped);
}

const run = Effect.fn("check.run")(function* (work: Work[], directory: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(directory, { recursive: true });
  const perform = Effect.fnUntraced(function* (step: Work) {
    const started = performance.now();
    const completed = yield* Effect.scoped(execute(step)).pipe(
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
});

function request(args: string[]) {
  const [mode = "", value, output] = args;
  const usage =
    "Use --quick, --changed, --SUITE, --matrix, --job NAME DIRECTORY, --receipts DIRECTORY or --reconcile DIRECTORY";
  if (mode === "--job") {
    ok(value && output && args.length === 3, usage);
    return { mode, job: value, directory: output, selection: "" };
  }
  if (["--receipts", "--reconcile"].includes(mode)) {
    ok(value && args.length === 2, usage);
    return { mode, directory: value, selection: "" };
  }
  ok(!args.length || (args.length === 1 && /^--[a-z-]+$/u.test(mode)), usage);
  return { mode, selection: mode === "--matrix" ? "" : mode.slice(2) };
}

function changedPaths(changes: Revision["changes"]) {
  const paths = new Set<string>();
  for (const { before, after } of changes) {
    if (before) paths.add(before.path);
    if (after) paths.add(after.path);
  }
  return [...paths];
}

const main = Effect.fn("check.main")(function* (args: string[]) {
  const { mode, job, selection, directory: destination } = request(args);
  const revision = yield* capture(".", null);
  const changes = selection === "changed" ? changedPaths(revision.changes) : [];
  const steps = graph(revision.head.glob("**/*"), profile, selection, changes);
  if (mode === "--matrix") {
    console.log(JSON.stringify(jobs(steps)));
    return;
  }
  const name = profile.name + "/" + (selection || "check");
  const plan = obligations({ tree: revision.head.id, profile: name, steps });
  const work = steps.flatMap((step, i) => {
    const expected = plan[i];
    ok(expected);
    return !job || step.job === job ? [{ ...step, expected }] : [];
  });
  ok(work.length, "Unknown job " + job);
  const fs = yield* FileSystem.FileSystem;
  const directory = destination ?? (yield* fs.makeTempDirectoryScoped({ prefix: "tenet-check-" }));
  if (mode !== "--reconcile") {
    if (job && job !== "standalone" && work.some((step) => step.binary)) {
      const build = steps.find((s) => s.id === "build");
      ok(build);
      yield* launch(build.argv);
    }
    yield* run(work, directory);
  }
  if (yield* changedSince(revision))
    return yield* new VerificationError({ message: "Checkout changed during verification" });
  const receipts = yield* readReceipts(directory);
  reconcile(
    work.map((item) => item.expected),
    receipts,
  );
  console.log("Verified", name, receipts.length, "guarantees");
});

if (import.meta.main)
  BunRuntime.runMain(
    main(process.argv.slice(2)).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );
