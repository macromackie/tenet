import { expect, test } from "bun:test";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { profile } from "./check-profile.ts";
import { graph, publicProfile, type Profile } from "./check.ts";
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

function evalSteps(workers: string, selection: string) {
  const paths = [
    ...sharedPaths,
    workflow,
    ".context/index.md",
    "workspaces/evals/test/warm.test.ts",
    "workspaces/evals/test/warm-zero-parse.test.ts",
    "workspaces/evals/test/rubric-grounding.test.ts",
    "workspaces/evals/test/example.heavy.test.ts",
  ];
  const { CI, TENET_EVAL_WORKERS } = process.env;
  try {
    process.env.CI = "true";
    process.env.TENET_EVAL_WORKERS = workers;
    return graph(paths.sort(), active, selection);
  } finally {
    if (CI === undefined) delete process.env.CI;
    else process.env.CI = CI;
    if (TENET_EVAL_WORKERS === undefined) delete process.env.TENET_EVAL_WORKERS;
    else process.env.TENET_EVAL_WORKERS = TENET_EVAL_WORKERS;
  }
}

if (active.name === "factory") {
  test("CI caps evals at two workers and runs the warm suites serially", () => {
    const steps = evalSteps("4", "");
    expect(steps.find((step) => step.id === "evals-warm")).toMatchObject({
      concurrency: 1,
      selected: [
        "workspaces/evals/test/warm-zero-parse.test.ts",
        "workspaces/evals/test/warm.test.ts",
      ],
    });
    expect(steps.find((step) => step.id === "evals-rest")).toMatchObject({
      workers: 2,
      timeout: 30000,
      selected: ["workspaces/evals/test/rubric-grounding.test.ts"],
    });
    expect(evalSteps("", "evals").find((s) => s.id === "evals")).toMatchObject({ workers: 2 });
    expect(evalSteps("1", "evals-full").find((s) => s.id === "evals-full")).toMatchObject({
      workers: 1,
      timeout: 60000,
    });
  });

  test("release export preserves the shared suites without Factory settings or dogfood", async () => {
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
    expect(projected).toBe(
      original
        .split("\n")
        .filter(
          (line) => !line.startsWith("  TENET_CHECK_") && !line.startsWith("  TENET_EVAL_WORKERS:"),
        )
        .join("\n"),
    );
    expect(await Bun.file(join(dest.path, "scripts/check-dogfood.ts")).exists()).toBeFalse();
    expect(await Bun.file(join(dest.path, "scripts/check.test.ts")).text()).not.toMatch(
      /await import\("\.\/check-dogfood\.ts"\)/u,
    );
    const paths = [...new Bun.Glob("**/*.ts").scanSync(dest.path), workflow].sort();
    const ids = graph(paths, publicProfile).map((s) => s.id);
    const shared = evalSteps("2", "").filter(
      (s) => !s.job.startsWith("evals-") && !["dogfood", "knowledge"].includes(s.id),
    );
    expect(ids).toEqual(shared.map((s) => s.id));
    expect(await Bun.file(join(dest.path, "scripts/check-profile.ts")).text()).toBe(
      "export const profile = undefined;\n",
    );
  });
} else {
  test("the public workflow has no evaluation workers", async () => {
    expect(await Bun.file(workflow).text()).not.toContain("TENET_EVAL_WORKERS");
  });
}
