import { deepStrictEqual, ok } from "node:assert";
import { Schema } from "effect";

type Job =
  | "static"
  | "standalone"
  | "review"
  | "core-c"
  | "core-d"
  | "web"
  | "evals-warm"
  | `evals-rest-${"a" | "b" | "c"}`;
export type Command = readonly [string, ...string[]];
type Tests = {
  files: string[];
  workers?: number;
  concurrency?: number;
  timeout?: number;
  durable?: boolean;
};
export type Suite = {
  id: string;
  job: Job;
  binary?: boolean;
  after?: "site";
} & ({ command: Command } | Tests);
export type Profile = {
  name: "factory" | "public";
  quick?: readonly string[];
  suites: (source: { paths: readonly string[]; tests: string[] }) => Suite[];
};
export const publicProfile: Profile = { name: "public", suites: () => [] };

const core = "workspaces/core/test/";
const web = "workspaces/web/";
const docs = web + "test/docs.test.ts";
function coreSuites(tests: string[]): Suite[] {
  const remaining = new Set(tests.filter((path) => path.startsWith(core)));
  function take(...names: string[]) {
    const files = names.map((name) => core + name);
    for (const file of files) ok(remaining.delete(file), "Missing or duplicate test " + file);
    return files;
  }
  function group(pattern: RegExp) {
    const files = [...remaining].filter((file) => pattern.test(file.slice(core.length)));
    for (const file of files) remaining.delete(file);
    return files;
  }

  const standalone = take("bootstrap.test.ts", "distribution.test.ts");
  const history = take("review/history.test.ts", "review/resume.test.ts");
  const a = take("review/budget.test.ts", "review/harness.test.ts");
  const b = take("review/ask.test.ts", "review/challenge.test.ts", "review/handles.test.ts");
  const c = group(/^(cli|check|contracts)\//u);
  const storage = group(/^storage\//u);
  return [
    { id: "standalone", job: "standalone", files: standalone, durable: true, binary: true },
    { id: "core-history", job: "static", workers: 2, files: history, durable: true },
    { id: "core-a", job: "review", workers: 2, files: a },
    { id: "core-b", job: "review", workers: 2, files: b },
    { id: "core-c", job: "core-c", workers: 2, files: c },
    { id: "core-d", job: "core-d", workers: 2, files: [...remaining] },
    { id: "core-storage", job: "core-d", workers: 2, files: storage, durable: true },
  ];
}

function definitions(paths: readonly string[], tests: string[], projection: Profile): Suite[] {
  const workflows = paths.filter((path) => /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path));
  ok(workflows.length, "No workflows discovered");
  return [
    { id: "build", job: "standalone", command: ["mise", "run", "build"] },
    { id: "smoke", job: "standalone", binary: true, command: ["mise", "run", "smoke"] },
    { id: "actionlint", job: "static", command: ["actionlint", ...workflows] },
    { id: "typecheck", job: "static", command: ["mise", "run", "typecheck"] },
    { id: "lint", job: "static", command: ["mise", "run", "lint"] },
    { id: "format", job: "static", command: ["mise", "run", "format"] },
    { id: "verification", job: "static", files: tests.filter((p) => p.startsWith("scripts/")) },
    ...coreSuites(tests),
    { id: "site", job: "web", binary: true, command: ["mise", "run", "web"] },
    {
      id: "web",
      job: "web",
      binary: true,
      workers: 2,
      concurrency: 2,
      files: tests.filter((p) => p.startsWith(web) && p !== docs),
    },
    { id: "web-pages", job: "web", after: "site", files: [docs] },
    { id: "deployment", job: "web", after: "site", command: ["mise-tasks/deploy-web", "--verify"] },
    ...projection.suites({ paths, tests }),
  ];
}

function isStatic(s: Suite) {
  return s.job === "static" && s.id !== "core-history";
}

function quick(suites: Suite[], projection: Profile): Suite[] {
  const files = [
    core + "effect-standard.test.ts",
    core + "check/reducer.test.ts",
    core + "review/telemetry.test.ts",
    core + "hygiene.test.ts",
    ...(projection.quick ?? []),
  ];
  for (const path of files)
    ok(
      suites.some((s) => "files" in s && s.files.includes(path)),
      "Missing quick test " + path,
    );
  return [{ id: "quick", job: "static", workers: 2, files }];
}

function touchedTests(path: string, tests: string[]) {
  if (tests.includes(path)) return [path];
  if (path.startsWith("workspaces/evals/")) return evalTests(path, tests);
  const match = /^workspaces\/core\/(?:src|test)\/([^/]+)\//u.exec(path);
  if (match) {
    if (match[1] === "distribution") return [core + "distribution.test.ts"];
    const direct = path.replace("/src/", "/test/").replace(/\.ts$/u, ".test.ts");
    if (tests.includes(direct)) return [direct];
    return tests.filter((p) => p.startsWith(core + match[1] + "/"));
  }
  if (path.startsWith(core)) return tests.filter((p) => p.startsWith(core));
  if (path.startsWith("workspaces/core/") || path === "mise-tasks/build")
    return [core + "bootstrap.test.ts", core + "distribution.test.ts"];
  return [];
}

function evalTests(path: string, tests: string[]) {
  const root = "workspaces/evals/test/";
  const owner = /^workspaces\/evals\/(?:src|fixtures)\/(?:track-)?([^/]+)\//u.exec(path)?.[1];
  const files = tests.filter((p) => p.startsWith(root));
  if (!owner) return files;
  const focused = files.filter((p) => {
    const name = p.slice(root.length);
    return name.startsWith(owner + ".") || name.startsWith(owner + "-");
  });
  return focused.length ? focused : files;
}

function affectedCommands(paths: readonly string[]) {
  const ids = new Set<string>();
  if (paths.some((p) => p.startsWith("workspaces/evals/"))) ids.add("certify");
  if (paths.includes("mise-tasks/smoke")) ids.add("smoke");
  if (
    paths.some((p) => p.startsWith(web) || p === "mise-tasks/deploy-web" || p === "mise-tasks/web")
  )
    ids.add("web");
  return ids;
}

function changed(suites: Suite[], tests: string[], paths: readonly string[]) {
  const touched = new Set(paths.flatMap((path) => touchedTests(path, tests)));
  const commands = affectedCommands(paths);
  const selected: Suite[] = [];
  for (const suite of suites) {
    if (isStatic(suite) || commands.has(suite.id) || commands.has(suite.job)) selected.push(suite);
    else if ("files" in suite) {
      const files = suite.files.filter((file) => touched.has(file));
      if (files.length) selected.push({ ...suite, files });
    }
  }
  if (selected.some((s) => s.binary)) {
    const build = suites.find((s) => s.id === "build");
    ok(build);
    selected.unshift(build);
  }
  return selected;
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
      return suites.filter(isStatic);
    case "evals-rest":
      return suites.filter((s) => s.job.startsWith("evals-rest-"));
    case "evals":
      return suites.filter((s) => s.job.startsWith("evals-"));
    default: {
      const target = suites.find((s) => s.id === selection);
      return suites.filter((s) => s.id === selection || s.id === target?.after);
    }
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
export type Step = ReturnType<typeof step>;

export function graph(
  paths: readonly string[],
  projection: Profile,
  selection = "",
  changes: readonly string[] = [],
) {
  const tests = paths.filter((p) =>
    /^(?:workspaces\/[^/]+\/test\/|scripts\/).*[._](?:test|spec)\.[cm]?[jt]sx?$/u.test(p),
  );
  const suites = definitions(paths, tests, projection);
  const covered = suites.flatMap((s) => ("files" in s ? s.files : []));
  deepStrictEqual(covered.sort(), tests, "Incomplete or duplicate suite membership");
  ok(new Set(suites.map((s) => s.id)).size === suites.length, "Duplicate guarantee");
  if (selection === "quick") return quick(suites, projection).map(step);
  if (selection === "changed") return changed(suites, tests, changes).map(step);
  const steps = select(suites, selection).map(step);
  ok(steps.length, "Unknown check suite: " + selection);
  return steps;
}

export function jobs(steps: readonly Step[]) {
  return [...new Set(steps.map((s) => s.job))];
}

export function verifyMatrix(source: string, steps: readonly Step[]) {
  const strategy = Schema.Struct({ matrix: Schema.Unknown });
  const Jobs = Schema.Struct({
    verify: Schema.Struct({ strategy }),
    check: Schema.Struct({ needs: Schema.Array(Schema.String) }),
  });
  const workflow = Schema.decodeUnknownSync(Schema.Struct({ jobs: Jobs }))(Bun.YAML.parse(source));
  deepStrictEqual(workflow.jobs.verify.strategy.matrix, { job: jobs(steps) });
  deepStrictEqual(workflow.jobs.check.needs, ["verify"]);
}
