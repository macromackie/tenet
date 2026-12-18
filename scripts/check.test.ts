import { expect, test } from "bun:test";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deferred, Effect } from "effect";
import { schedule } from "./check.ts";
import { profile } from "./check-profile.ts";
import { graph, publicProfile, type Profile, verifyMatrix } from "./check-graph.ts";
import { completedTests, obligations, reconcile } from "./check-receipt.ts";
import { fingerprint } from "../workspaces/core/src/snapshot/index.ts";

const sharedPaths = [
  ...new Bun.Glob("workspaces/{core,web}/test/**/*.ts").scanSync("."),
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

test("a successful test process cannot certify a skipped test", () => {
  const result = (count: number) =>
    `<testsuites skipped="${count}" failures="0"><testsuite file="a.test.ts" tests="2" skipped="${count}" failures="0"/></testsuites>`;
  expect(completedTests(result(0))).toEqual(["a.test.ts"]);
  expect(() => completedTests(result(1))).toThrow();
});

const active: Profile = profile ?? publicProfile;
const workflow = ".github/workflows/check.yml";

const paths = [...sharedPaths, workflow];
if (active.name === "factory") {
  paths.push(".context/index.md", ...new Bun.Glob("workspaces/evals/test/**/*.ts").scanSync("."));
}
paths.sort();
const full = graph(paths, active);

test("the static Check matrix schedules every independently discovered job exactly once", async () => {
  const source = await Bun.file(workflow).text();
  verifyMatrix(source, full);
  expect(() => verifyMatrix(source.replace("- core-d", "- core-c"), full)).toThrow();
});

test("only the durability suites keep full fsync, including newly discovered storage tests", () => {
  const added = "workspaces/core/test/storage/recovery.test.ts";
  const steps = graph([...paths, added].sort(), active);
  const durable = steps.filter((s) => "files" in s && s.durable);
  expect(durable.map((s) => s.id)).toEqual(["standalone", "core-history", "core-storage"]);
  const members = durable.flatMap((s) => s.selected);
  expect(members).toContain(added);
  for (const name of ["history", "resume"]) {
    expect(members).toContain("workspaces/core/test/review/" + name + ".test.ts");
  }
});

test("inner loops cannot satisfy full obligations even for an identical static step", () => {
  const tree = fingerprint("checkout");
  const check = obligations({ tree, profile: active.name + "/check", steps: full });
  const quick = graph(paths, active, "quick");
  const changed = graph(paths, active, "changed", [
    "workspaces/core/src/check/reducer.ts",
    "workspaces/core/test/storage/lease.test.ts",
  ]);
  const members = quick.flatMap((s) => s.selected);
  expect(members).toHaveLength(active.name === "factory" ? 5 : 4);
  expect(changed.map((s) => s.id)).toEqual([
    "actionlint",
    "typecheck",
    "lint",
    "format",
    "verification",
    "core-c",
    "core-storage",
    ...(active.name === "factory" ? ["knowledge"] : []),
  ]);
  const reducer = "workspaces/core/test/check/reducer.test.ts";
  expect(members).toContain(reducer);
  expect(changed.find((s) => s.id === "core-c")?.selected).toEqual([reducer]);
  for (const [name, steps] of Object.entries({ quick, changed })) {
    const partial = obligations({ tree, profile: active.name + "/" + name, steps });
    const receipts = partial.map((s) => ({
      ...s,
      completed: s.selected,
      outcome: "passed" as const,
      durationMs: 1,
    }));
    reconcile(partial, receipts);
    expect(() => reconcile(check, receipts)).toThrow(/unexpected|stale/iu);
  }
});

test("standalone runs alone and a stalled site allows candidate tests but blocks page reads", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const candidate = yield* Deferred.make<void>();
      const steps = full.filter((s) => s.job === "web" || ["build", "standalone"].includes(s.id));
      const finished = new Set<string>();
      const perform = Effect.fnUntraced(function* (step: (typeof full)[number]) {
        if (step.id === "standalone") expect([...finished]).toEqual(["build"]);
        if (step.job === "web") expect(finished.has("standalone")).toBeTrue();
        if (step.id === "site") yield* Deferred.await(candidate);
        if (step.id === "web") yield* Deferred.succeed(candidate, undefined);
        if (["web-pages", "deployment"].includes(step.id)) expect(finished.has("site")).toBeTrue();
        finished.add(step.id);
        return true;
      });
      yield* schedule(steps, perform, 3);
      expect(finished).toEqual(new Set(steps.map((s) => s.id)));
      const ran: string[] = [];
      yield* schedule(
        steps,
        (s) =>
          Effect.sync(() => {
            ran.push(s.id);
            return s.id !== "site";
          }),
        3,
      );
      expect(ran).toContain("web");
      expect(ran).not.toContain("web-pages");
      expect(ran).not.toContain("deployment");
    }).pipe(Effect.timeout("2 seconds")),
  ));

if (active.name === "factory") {
  test("two warm workers, three balanced partitions and one certification cover every eval file", () => {
    const added = "workspaces/evals/test/new.test.ts";
    const steps = graph([...paths, added].sort(), active, "evals");
    const rest = steps.filter((s) => s.id.startsWith("evals-rest-"));
    expect(rest).toHaveLength(3);
    expect(steps.filter((s) => s.id === "certify")).toHaveLength(1);
    expect(steps.find((s) => s.id === "evals-warm")).toMatchObject({
      workers: 2,
      selected: [
        "workspaces/evals/test/warm-zero-parse.test.ts",
        "workspaces/evals/test/warm.test.ts",
      ],
    });
    for (const suite of rest) expect(suite).toMatchObject({ workers: 2, timeout: 60000 });
    expect(rest.flatMap((s) => s.selected).filter((p) => p === added)).toHaveLength(1);
    expect(rest.filter((s) => s.binary)).toHaveLength(1);
    for (const name of ["runner", "trajectory", "cli", "parallel"])
      expect(rest.find((s) => s.binary)?.selected).toContain(
        "workspaces/evals/test/" + name + ".test.ts",
      );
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
    expect(projected).toBe(
      original
        .split("\n")
        .filter(
          (line) =>
            !line.startsWith("  TENET_EVAL_WORKERS:") && !line.startsWith("          - evals-"),
        )
        .join("\n"),
    );
    const shared = full.filter((s) => !s.job.startsWith("evals-") && s.id !== "knowledge");
    expect(steps.map((s) => s.id)).toEqual(shared.map((s) => s.id));
    expect(await Bun.file(join(dest.path, "scripts/check-profile.ts")).text()).toBe(
      "export const profile = undefined;\n",
    );
  });
} else {
  test("the public workflow has no evaluation workers", async () => {
    expect(await Bun.file(workflow).text()).not.toContain("TENET_EVAL_WORKERS");
  });
}
