import { expect } from "bun:test";
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { testRun } from "../../src/graph/automation/test-selection.ts";
import { effectTest } from "../fixture.ts";
import { graphOf } from "./fixture.ts";

const plan = readFileSync(new URL("../../../../scripts/check-graph.ts", import.meta.url), "utf8");
const runner = `import { graph } from "./plan";
export function run(options) { return options.graph(snapshot.glob("**/*")) }
run({graph: paths => graph(paths, profile)});`;
const pi = `import { piGraph } from "./plan";
import { run } from "./runner";
run({graph: piGraph});`;
const core = "workspaces/core/test/";
const reserved = ["bootstrap", "distribution"];
const selected = [
  "cli/commands",
  "cli/recheck",
  "cli/renderer",
  "cli/vertical",
  "check/reuse-precision",
  "review/history",
  "review/resume",
  "review/assignment",
  "graph/syntax",
  "storage/store",
];
const path = (name: string) => core + name + ".test.ts";
const inspect = Effect.fnUntraced(function* (code: string, caller = pi) {
  const graph = yield* graphOf({
    "plan.ts": code,
    "runner.ts": runner,
    "pi.ts": caller,
    "scripts/check.test.ts": "",
    "other.test.ts": "",
    ".github/workflows/main.yml": "",
    ...Object.fromEntries([...reserved, ...selected].map((name) => [path(name), ""])),
  });
  const commands = (yield* graph.automationFacts("plan.ts")).value?.commands ?? [];
  return commands.flatMap((c) => testRun(c) ?? []);
});

const expectComplete = Effect.fnUntraced(function* (source: string) {
  const runs = yield* inspect(source);
  expect(runs.flatMap((run) => run.gaps)).toEqual([]);
  expect(runs.flatMap((run) => run.include).sort()).toEqual(
    ["./scripts/check.test.ts", ...selected.map((name) => "./" + path(name))].sort(),
  );
});

effectTest("the shared compiler covers Check and Pi, excluding release files", function* () {
  yield* expectComplete(plan);
});

effectTest("an independent assertion does not invalidate the core partition", function* () {
  const checked = plan.replace(
    "  deepStrictEqual([...release",
    "  ok(all.length > 0);\n  deepStrictEqual([...release",
  );
  expect(checked).not.toBe(plan);
  yield* expectComplete(checked);
});

effectTest("declaration and return order do not determine the reserved group", function* () {
  const reordered = plan.replace(/(  const release:.*\n)(  const review =.*\n)/u, "$2$1");
  expect(reordered).not.toBe(plan);
  const renamed = reordered
    .replaceAll("corePartition", "selection")
    .replaceAll("partitionCore", "divide")
    .replaceAll(/\ball\b/gu, "inventory")
    .replaceAll(/\brelease\b/gu, "reserved")
    .replace("return { reserved, pi, fast };", "return { fast, release: reserved, pi };")
    .replace("...reserved, ...pi, ...fast", "...pi, ...fast, ...reserved")
    .replace("const { fast }", "const { fast: quick }")
    .replace("...fast, ...scriptTests", "...quick, ...scriptTests")
    .replace("...fastCoreSuites(fast)", "...fastCoreSuites(quick)");
  yield* expectComplete(renamed);
});

const expectGap = Effect.fnUntraced(function* (code: string) {
  expect(code).not.toBe(plan);
  const runs = yield* inspect(code);
  const original = plan.split("\n");
  const changed = code.split("\n").find((line, index) => line !== original[index]);
  expect(runs.flatMap((run) => run.gaps).join(), changed).toContain("dynamic test selection");
});

effectTest(
  "only an immutable, disjoint partition with an independent assertion earns credit",
  function* () {
    for (const code of [
      plan.replace("...release, ...pi, ...fast", "...release, ...fast"),
      plan.replace("...release, ...pi, ...fast", "...fast, ...pi, ...fast"),
      plan.replace("!release.includes(path)", "release.includes(path)"),
      plan.replace(path("bootstrap"), path("distribution")),
      plan.replace(path("cli/commands"), path("review/history")),
      plan.replace(path("cli/commands"), path("absent")),
      plan.replace("return { release, pi, fast }", "return { release: fast, pi, fast: release }"),
      plan.replace("return { release, pi, fast }", "pi.pop(); return { release, pi, fast }"),
      plan.replace("...corePartition.pi.files", "...corePartition.pi.files.slice(1)"),
      plan.replace("const review =", "const saved = mutate(release); const review ="),
      plan + "\ncorePartition.pi.files.pop();",
      plan + "\ncorePartition.pi.prefix = '';",
      plan + "\nconst alias = corePartition.reserved;",
      plan.replace("const all =", "const deepStrictEqual = () => {}; const all ="),
      plan.replace("...fast].sort(), all", "...fast].sort(), fast"),
    ])
      yield* expectGap(code);
  },
);

effectTest("a partial or unresolved plan leaves shared test selection unknown", function* () {
  for (const code of [
    plan.replace("return suites.map(compileStep);", "return suites.map(compileStep).slice(1);"),
    plan.replace("return suites.map(compileStep);", "return [];"),
    plan.replace(
      "return suites.map(compileStep);",
      "const compileStep = other; return suites.map(compileStep);",
    ),
    plan.replace("covered.sort(), pi", "covered.sort(), choose(pi)"),
    plan.replace("covered.sort(), tests", "covered.sort(), tests.slice(1)"),
    plan.replace("...fast, ...scriptTests", "...fast"),
    plan.replace("...fast, ...scriptTests", "...fast.filter(keep), ...scriptTests"),
    plan.replace("...fast, ...scriptTests", "...fast, ...workflows"),
    plan.replace("files: scriptTests", "files: scriptTests.slice(1)"),
    plan.replace("selected = [...suite.files]", "selected = [...suite.files.slice(1)]"),
    plan.replace("--max-concurrency=", "--exclude="),
    plan.replace("const tests = [...fast", "const changed = mutate(fast); const tests = [...fast"),
    plan.replace(
      "const tests = [...fast",
      "const changed = mutate(scriptTests); const tests = [...fast",
    ),
    plan.replace("const tests = [...fast", "const alias = fast; const tests = [...fast"),
    plan.replace("ok(selected.length", "argv.pop(); ok(selected.length"),
    plan
      .replace("...fast, ...scriptTests", "...fast, ...subset")
      .replace(
        "const tests = [...fast",
        "const subset = scriptTests.filter(f => f.endsWith('check.test.ts')); const tests = [...fast",
      )
      .replace("files: scriptTests", "files: subset"),
    plan.replace(
      "const remaining = new Set(pi)",
      "const changed = mutate(pi); const remaining = new Set(pi)",
    ),
    plan.replace(
      "const { pi } = partitionCore(paths)",
      "const { pi } = partitionCore(paths.slice(1))",
    ),
    plan.replace(
      "return { ...suite, argv, selected };",
      "return { ...suite, argv: argv.slice(1), selected };",
    ),
  ])
    yield* expectGap(code);
  const incomplete = yield* inspect(plan, pi.replace("graph: piGraph", "graph: choose(piGraph)"));
  expect(incomplete.flatMap((r) => r.gaps).join()).toContain("dynamic test selection");
  const unreachable = yield* inspect(plan, "");
  expect(unreachable.flatMap((r) => r.gaps).join()).toContain("dynamic test selection");
});
