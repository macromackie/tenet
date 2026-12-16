import { expect, test } from "bun:test";
import { graph, publicProfile } from "./check.ts";
import { completedTests, obligations, reconcile } from "./check-receipt.ts";
import { fingerprint } from "../workspaces/core/src/snapshot/index.ts";

test("a new core test must run exactly once even outside balanced directories", () => {
  const added = "workspaces/core/test/new/nested.spec.ts";
  const paths = [
    ...new Bun.Glob("workspaces/{core,web}/test/**/*.ts").scanSync("."),
    ...new Bun.Glob("scripts/**/*.ts").scanSync("."),
  ];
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
    '<testsuites skipped="' +
    count +
    '" failures="0"><testsuite file="a.test.ts" tests="2" skipped="' +
    count +
    '" failures="0"/></testsuites>';
  expect(completedTests(result(0))).toEqual(["a.test.ts"]);
  expect(() => completedTests(result(1))).toThrow();
});
