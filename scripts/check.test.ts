import { expect, test } from "bun:test";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deferred, Effect } from "effect";
import { defaultPermits, schedule } from "./check.ts";
import { profile } from "./check-profile.ts";
import {
  compileStep,
  graph,
  partitionCore,
  piGraph,
  publicProfile,
  suiteWorkers,
  type Profile,
  verifyMatrix,
} from "./check-graph.ts";
import { decodeJUnit, obligations, reconcile } from "./check-receipt.ts";
import { fingerprint } from "../workspaces/core/src/snapshot/index.ts";

const sharedPaths = [
  ...new Bun.Glob("workspaces/core/test/**/*.ts").scanSync("."),
  ...new Bun.Glob("scripts/**/*.ts").scanSync("."),
];
test("a new core test must run exactly once even outside balanced directories", () => {
  const added = "workspaces/core/test/new/nested.spec.ts";
  const paths = [...sharedPaths];
  const steps = graph([...paths, added, ".github/workflows/check.yml"].sort(), publicProfile);
  const tree = fingerprint("checkout");
  const plan = obligations({ tree, profile: "public", steps });
  const receipts = plan.map((step) => ({
    ...step,
    completed: step.selected,
    outcome: "passed" as const,
    durationMs: 1,
  }));
  const residual = receipts.find((r) => r.completed.includes(added));
  if (!residual) throw new Error("Missing residual suite");
  const others = receipts.filter((r) => r !== residual);
  expect(() => reconcile(plan, receipts)).not.toThrow();
  expect(() => reconcile(plan, others)).toThrow();
  const [duplicate] = others;
  if (!duplicate) throw new Error("Missing control suite");
  expect(() => reconcile(plan, [...others, duplicate])).toThrow();
  const failed = { ...residual, outcome: "failed" as const };
  expect(() => reconcile(plan, [...others, failed])).toThrow();
  const skipped = residual.completed.filter((p) => p !== added);
  expect(() => reconcile(plan, [...others, { ...residual, completed: skipped }])).toThrow();
  const reused = { ...residual, outcome: "reused" as const, original: residual };
  expect(() => reconcile(plan, [...others, reused])).not.toThrow();
  const stale = { ...residual, tree: fingerprint("stale") };
  expect(() => reconcile(plan, [...others, { ...reused, original: stale }])).toThrow();
});

test("JUnit reports completions and available timings only for successful suites", () => {
  const result = (count: number) =>
    `<testsuites skipped="${count}" failures="0">
      <testsuite file="b.test.ts" tests="1" skipped="0" failures="0" time="0.125"/>
      <testsuite file="a.test.ts" tests="2" skipped="${count}" failures="0"/>
    </testsuites>`;
  expect(decodeJUnit(result(0))).toEqual({
    completed: ["a.test.ts", "b.test.ts"],
    timings: { "b.test.ts": 125 },
  });
  expect(() => decodeJUnit(result(1))).toThrow();
});

const active: Profile = profile ?? publicProfile;
const workflow = ".github/workflows/check.yml";

const paths = [...sharedPaths, workflow];
if (active.name === "factory") {
  paths.push(".context/index.md");
}
paths.sort();
const full = graph(paths, active);

test("the static Check matrix schedules every independently discovered job exactly once", async () => {
  const source = await Bun.file(workflow).text();
  verifyMatrix(source, full);
  expect(() => verifyMatrix(source.replace("- core-b", "- core-a"), full)).toThrow();
});

test("core test partitioning covers every core test exactly once across check, pi test and release", () => {
  const addedFast = "workspaces/core/test/storage/recovery.test.ts";
  const addedReview = "workspaces/core/test/review/extra.test.ts";
  const all = [...paths, addedFast, addedReview].sort();
  const parts = partitionCore(all);
  expect(parts.release).toEqual([
    "workspaces/core/test/bootstrap.test.ts",
    "workspaces/core/test/distribution.test.ts",
  ]);
  expect(parts.fast).toContain(addedFast);
  expect(parts.pi).toContain(addedReview);

  expect(partitionCore(all.toReversed())).toEqual(parts);
  expect(() => partitionCore(all.filter((path) => path !== parts.release[0]))).toThrow();
  expect(() => partitionCore([...all, ...parts.release])).toThrow();
  const checkSteps = graph(all, active);
  const piSteps = piGraph(all);
  const durableCheck = checkSteps.filter((s) => "files" in s && s.durable);
  const durablePi = piSteps.filter((s) => "files" in s && s.durable);
  expect(durableCheck.map((s) => s.id)).toEqual(["core-storage"]);
  expect(durableCheck.flatMap((s) => s.selected)).toContain(addedFast);
  expect(durablePi.map((s) => s.id)).toEqual(["pi-history"]);
  expect(durablePi.flatMap((s) => s.selected)).toEqual([
    "workspaces/core/test/review/history.test.ts",
    "workspaces/core/test/review/resume.test.ts",
  ]);
});

test("local scaling right-sizes permits and workers while CI stays bounded", () => {
  expect(defaultPermits(true, 18)).toBe(4);
  expect(defaultPermits(false, 18)).toBe(9);
  expect(defaultPermits(false, 4)).toBe(4);

  expect(suiteWorkers(8, true, 18)).toBe(2);
  expect(suiteWorkers(6, true, 18)).toBe(2);
  expect(suiteWorkers(8, false, 18)).toBe(8);
  expect(suiteWorkers(6, false, 18)).toBe(6);
  expect(suiteWorkers(8, false, 6)).toBe(4);
  expect(suiteWorkers(8, false, 4)).toBe(2);
  expect(suiteWorkers(4, false, 18)).toBe(4);
});

const fakeStep = (id: string, extra: { after?: string } = {}) =>
  compileStep({ id, job: "a", command: [id], ...extra });

test("independent work overlaps while each dependent waits for its prerequisite to pass", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const lintStarted = yield* Deferred.make<void>();
      const steps = [
        fakeStep("build"),
        fakeStep("lint"),
        fakeStep("suite", { after: "build" }),
        fakeStep("report", { after: "suite" }),
      ];
      const finished = new Set<string>();
      const perform = Effect.fnUntraced(function* (step: (typeof steps)[number]) {
        if (step.id === "build") yield* Deferred.await(lintStarted);
        if (step.id === "lint") yield* Deferred.succeed(lintStarted, undefined);
        if (step.after) expect(finished.has(step.after)).toBeTrue();
        finished.add(step.id);
        return true;
      });
      yield* schedule(steps, perform, 4);
      expect(finished).toEqual(new Set(["build", "lint", "suite", "report"]));

      const ran: string[] = [];
      yield* schedule(
        steps,
        (step) => Effect.sync(() => (ran.push(step.id), step.id !== "build")),
        4,
      );
      expect(new Set(ran)).toEqual(new Set(["build", "lint"]));
    }).pipe(Effect.timeout("2 seconds")),
  ));

test("work-conserving scheduling backfills free permits instead of head-of-line blocking", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const unblockBig = yield* Deferred.make<void>();
      const steps = full.filter((s) => ["core-b", "core-storage", "lint"].includes(s.id));
      const order: string[] = [];
      const perform = Effect.fnUntraced(function* (step: (typeof full)[number]) {
        order.push(step.id);
        if (step.id === "core-b") yield* Deferred.await(unblockBig);
        if (step.id === "lint") yield* Deferred.succeed(unblockBig, undefined);
        return true;
      });
      const coreBCost = steps.find((s) => s.id === "core-b");
      const cost = coreBCost && "workers" in coreBCost ? (coreBCost.workers ?? 1) : 2;
      yield* schedule(steps, perform, cost + 1);
      expect(order).toContain("lint");
      expect(order).toContain("core-b");
      expect(order).toContain("core-storage");
    }).pipe(Effect.timeout("2 seconds")),
  ));

if (active.name === "factory") {
  test("check excludes evals, standalone latency, web walkthroughs and scripted Pi loops", () => {
    expect(
      full.some(
        (s) =>
          [
            "build",
            "standalone",
            "smoke",
            "site",
            "web",
            "web-pages",
            "deployment",
            "certify",
          ].includes(s.id) || s.id.startsWith("evals-"),
      ),
    ).toBeFalse();
  });

  test("release export preserves the shared suites without Factory settings", async () => {
    using dest = mkdtempDisposableSync(join(tmpdir(), "tenet-export-"));
    const result = Bun.spawnSync([
      process.execPath,
      "scripts/export-release.ts",
      "--out",
      dest.path,
    ]);
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const original = await Bun.file(workflow).text();
    const projected = await Bun.file(join(dest.path, workflow)).text();
    const exported = [...new Bun.Glob("**/*.ts").scanSync(dest.path), workflow].sort();
    const steps = graph(exported, publicProfile);
    verifyMatrix(projected, steps);
    expect(projected).toBe(original);
    const shared = full.filter((s) => s.id !== "knowledge");
    expect(steps.map((s) => s.id)).toEqual(shared.map((s) => s.id));
    expect(await Bun.file(join(dest.path, "scripts/check-profile.ts")).text()).toBe(
      "export const profile = undefined;\n",
    );
  });
} else {
  test("the public workflow has no evaluation jobs", async () => {
    const source = await Bun.file(workflow).text();
    expect(source).not.toContain("TENET_EVAL_WORKERS");
    expect(source).not.toContain("evals-");
  });
}
