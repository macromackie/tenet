import * as BunServices from "@effect/platform-bun/BunServices";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import { Effect, FileSystem } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { deepStrictEqual, ok } from "node:assert";
import { join } from "node:path";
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

type Job =
  | "static"
  | "standalone"
  | "review"
  | "integration"
  | "web"
  | "evals-warm"
  | "evals-rest"
  | "dogfood";
type Command = readonly [string, ...string[]];
type Tests = { files: string[]; workers?: number; timeout?: number; concurrency?: number };
export type Suite = {
  id: string;
  job: Job;
  stage?: 1 | 2;
} & ({ command: Command } | Tests);
type Discovery = {
  paths: readonly string[];
  tests: string[];
  selection: string;
  binding: string | undefined;
};
export type Profile = {
  bind?: (revision: Revision) => Effect.Effect<string, Error>;
  name: "factory" | "public";
  suites: (source: Discovery) => Suite[];
};
export const publicProfile: Profile = { name: "public", suites: () => [] };
const profile: Profile = factory ?? publicProfile;

const core = "workspaces/core/test/";
const standalone = ["bootstrap.test.ts", "distribution.test.ts"].map((name) => core + name);
function coreSuites(tests: string[]): Suite[] {
  const remaining = new Set(tests.filter((path) => path.startsWith(core)));
  function take(...names: string[]) {
    const files = names.map((name) => core + name);
    for (const file of files) ok(remaining.delete(file), "Missing or duplicate test " + file);
    return files;
  }
  for (const file of standalone) ok(remaining.delete(file), "Missing " + file);
  const history = take("review/history.test.ts", "review/resume.test.ts");
  const a = take("review/budget.test.ts", "review/harness.test.ts");
  const b = take("review/ask.test.ts", "review/challenge.test.ts", "review/handles.test.ts");
  const c = [...remaining].filter((file) =>
    /^(cli|check|contracts)\//u.test(file.slice(core.length)),
  );
  for (const path of c) remaining.delete(path);
  return [
    { id: "standalone", job: "standalone", files: standalone, stage: 2 },
    { id: "core-history", job: "static", stage: 1, workers: 2, files: history },
    { id: "core-a", job: "review", files: a },
    { id: "core-b", job: "review", files: b },
    { id: "core-c", job: "integration", workers: 2, files: c },
    { id: "core-d", job: "integration", stage: 1, files: [...remaining] },
  ];
}

function definitions(source: Discovery, projection: Profile): Suite[] {
  const { paths, tests } = source;
  const workflows = paths.filter((path) => /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path));
  ok(workflows.length, "No workflows discovered");
  return [
    { id: "build", job: "standalone", command: ["mise", "run", "build"] },
    { id: "smoke", job: "standalone", stage: 1, command: ["mise", "run", "smoke"] },
    { id: "actionlint", job: "static", command: ["actionlint", ...workflows] },
    { id: "typecheck", job: "static", command: ["mise", "run", "typecheck"] },
    { id: "lint", job: "static", command: ["mise", "run", "lint"] },
    { id: "format", job: "static", command: ["mise", "run", "format"] },
    { id: "verification", job: "static", files: tests.filter((p) => p.startsWith("scripts/")) },
    ...coreSuites(tests),
    { id: "site", job: "web", command: ["mise", "run", "web"] },
    {
      id: "web",
      job: "web",
      stage: 1,
      workers: 2,
      files: tests.filter((p) => p.startsWith("workspaces/web/")),
    },
    {
      id: "deployment",
      job: "web",
      stage: 2,
      command: ["mise-tasks/deploy-web", "--verify"],
    },
    ...projection.suites(source),
  ];
}

function select(suites: Suite[], selection: string) {
  switch (selection) {
    case "":
      return suites;
    case "unit":
      return suites.filter((s) => s.id.startsWith("core-"));
    case "core":
      return suites.filter((s) => s.id.startsWith("core-") || s.id === "standalone");
    case "native":
      return suites.filter((s) => s.id === "standalone");
    case "web":
      return suites.filter((s) => s.job === "web");
    case "static":
      return suites.filter((s) => s.job === "static" && s.id !== "core-history");
    case "evals-rest":
      return suites.filter((s) => s.job === "evals-rest");
    case "evals":
    case "evals-full":
      return suites.filter((s) => s.job === "evals-warm" || s.job === "evals-rest");
    default:
      return suites.filter((s) => s.id === selection);
  }
}

function step(suite: Suite) {
  let argv: Command;
  let selected: string[];
  if ("files" in suite) {
    const { workers, timeout = 30000 } = suite;
    const flags = ["--timeout", String(timeout)];
    if (suite.concurrency) flags.push("--max-concurrency=" + suite.concurrency);
    if (workers !== undefined) {
      ok(Number.isSafeInteger(workers) && workers > 0, "Invalid test worker count");
      flags.push("--parallel=" + workers);
    }
    selected = [...suite.files].sort();
    argv = ["bun", "--no-env-file", "test", ...flags, ...selected.map((p) => "./" + p)];
  } else {
    argv = suite.command;
    selected = [argv.join(" ")];
  }
  ok(selected.length, "Empty guarantee " + suite.id);
  return { ...suite, argv, selected };
}
type Step = ReturnType<typeof step>;

export function graph(
  paths: readonly string[],
  projection: Profile,
  selection = "",
  binding?: string,
) {
  const tests = paths.filter((p) =>
    /^(?:workspaces\/[^/]+\/test\/|scripts\/).*[._](?:test|spec)\.[cm]?[jt]sx?$/u.test(p),
  );
  const suites = definitions({ tests, paths, selection, binding }, projection);
  const covered = suites.flatMap((s) => ("files" in s ? s.files : []));
  const required = tests.filter(
    (path) =>
      selection === "evals-full" ||
      !path.startsWith("workspaces/evals/") ||
      !path.endsWith(".heavy.test.ts"),
  );
  deepStrictEqual(covered.sort(), required, "Incomplete or duplicate suite membership");
  ok(new Set(suites.map((s) => s.id)).size === suites.length, "Duplicate guarantee");
  const steps = select(suites, selection).map(step);
  ok(steps.length, "Unknown check suite: " + selection);
  return steps;
}

const launch = Effect.fn("check.launch")(function* ([program, ...args]: Command) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const code = yield* spawner.exitCode(
    ChildProcess.make(program, args, {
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
  yield* launch([...step.argv, "--reporter=junit", "--reporter-outfile=" + output]);
  const xml = yield* fs.readFileString(output);
  return yield* Effect.try({
    try: () => completedTests(xml),
    catch: (error) => new VerificationError({ message: step.id + ": " + String(error) }),
  });
});

type Work = { step: Step; expected: ReturnType<typeof obligations>[number] };
const run = Effect.fn("check.run")(function* (work: Work[], directory: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(directory, { recursive: true });
  const perform = Effect.fnUntraced(function* ({ step, expected }: Work) {
    const started = performance.now();
    const completed = yield* Effect.scoped(execute(step)).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          console.error(error.message);
          return [];
        }),
      ),
    );
    const result = yield* record({ expected, directory, started, completed });
    return result.outcome === "passed";
  });
  // A local runner hosts one CI job at a time, including the dedicated latency job.
  for (const group of Map.groupBy(work, ({ step }) => step.job).values()) {
    const stages = Map.groupBy(group, ({ step }) => step.stage ?? 0);
    for (const stage of [...stages.keys()].sort()) {
      const results = yield* Effect.forEach(stages.get(stage) ?? [], perform, { concurrency: 6 });
      if (results.includes(false)) break;
    }
  }
});

function request(args: string[]) {
  const [mode = "", value, output] = args;
  const usage =
    "Use --SUITE, --matrix, --job NAME DIRECTORY, --receipts DIRECTORY or --reconcile DIRECTORY";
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

const main = Effect.fn("check.main")(function* (args: string[]) {
  const { mode, job, selection, directory: destination } = request(args);
  const revision = yield* capture(".", null);
  const binding =
    profile.bind && ["", "dogfood"].includes(selection) ? yield* profile.bind(revision) : undefined;
  const steps = graph(revision.head.glob("**/*"), profile, selection, binding);
  if (mode === "--matrix") {
    console.log(JSON.stringify([...new Set(steps.map((s) => s.job))]));
    return;
  }
  const plan = obligations({
    tree: revision.head.id,
    profile: profile.name + "/" + (selection || "check"),
    steps,
  });
  const work = steps.flatMap((step, i) => {
    const expected = plan[i];
    ok(expected);
    return !job || step.job === job ? [{ step, expected }] : [];
  });
  ok(work.length, "Unknown job " + job);
  const fs = yield* FileSystem.FileSystem;
  const directory = destination ?? (yield* fs.makeTempDirectoryScoped({ prefix: "tenet-check-" }));
  if (mode !== "--reconcile") {
    if (job && ["integration", "web", "evals-rest", "dogfood"].includes(job)) {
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
  console.log("Verified", receipts.length, "guarantees");
});

if (import.meta.main)
  BunRuntime.runMain(
    main(process.argv.slice(2)).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );
