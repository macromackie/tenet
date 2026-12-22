import { deepStrictEqual, ok } from "node:assert";
import { availableParallelism } from "node:os";
import { Schema } from "effect";

export function suiteWorkers(
  localMax: number,
  ci = Boolean(process.env.CI),
  cpus = availableParallelism(),
): number {
  if (ci) return Math.min(2, localMax);
  return Math.max(2, Math.min(localMax, Math.max(2, cpus - 2)));
}

type Job = "static" | "core-a" | "core-b";
export type Command = readonly [string, ...string[]];
type Tests = {
  files: string[];
  workers?: number;
  concurrency?: number;
  timeout?: number;
  durable?: boolean;
};
export type Suite<J extends string = Job> = {
  id: string;
  job: J;
  after?: string;
} & ({ command: Command } | Tests);
export type Profile = {
  name: "factory" | "public";
  suites: (source: { paths: readonly string[]; tests: string[] }) => Suite[];
};
export const publicProfile: Profile = { name: "public", suites: () => [] };

const core = "workspaces/core/test/";
const corePartition = {
  reserved: ["workspaces/core/test/bootstrap.test.ts", "workspaces/core/test/distribution.test.ts"],
  pi: {
    prefix: "workspaces/core/test/review/",
    files: [
      "workspaces/core/test/check/reuse-precision.test.ts",
      "workspaces/core/test/cli/commands.test.ts",
      "workspaces/core/test/cli/recheck.test.ts",
      "workspaces/core/test/cli/renderer.test.ts",
      "workspaces/core/test/cli/vertical.test.ts",
    ],
  },
} as const;

export function partitionCore(paths: readonly string[]) {
  const all = paths
    .filter((p) => /^workspaces\/core\/test\/.*[._](?:test|spec)\.[cm]?[jt]sx?$/u.test(p))
    .sort();
  const release: string[] = [...corePartition.reserved];
  const review = all.filter((path) => path.startsWith(corePartition.pi.prefix));
  const pi = [...corePartition.pi.files, ...review].sort();
  const fast = all.filter((path) => !release.includes(path) && !pi.includes(path));

  deepStrictEqual([...release, ...pi, ...fast].sort(), all, "Core test partition mismatch");
  return { release, pi, fast };
}

function fastCoreSuites(fast: readonly string[]): Suite[] {
  const remaining = new Set(fast);
  function group(pattern: RegExp) {
    const files = [...remaining].filter((file) => pattern.test(file.slice(core.length)));
    for (const file of files) remaining.delete(file);
    return files;
  }
  const a = group(/^(cli|check|contracts)\//u);
  const storage = group(/^storage\//u);
  return [
    { id: "core-a", job: "core-a", workers: suiteWorkers(3), files: a },
    { id: "core-b", job: "core-b", workers: suiteWorkers(3), files: [...remaining] },
    { id: "core-storage", job: "core-b", workers: suiteWorkers(2), files: storage, durable: true },
  ];
}

export function compileStep<J extends string>(suite: Suite<J>) {
  let argv: Command;
  let selected: string[];
  if ("files" in suite) {
    const { workers, timeout = 30000 } = suite;
    const concurrency = suite.concurrency ?? (process.env.CI ? 2 : 3);
    const flags = ["--timeout", String(timeout), "--max-concurrency=" + concurrency];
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
export type Step<J extends string = Job> = ReturnType<typeof compileStep<J>>;

export function graph(paths: readonly string[], projection: Profile) {
  const workflows = paths.filter((path) => /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path));
  ok(workflows.length, "No workflows discovered");
  const scriptTests = paths
    .filter((p) => /^scripts\/.*[._](?:test|spec)\.[cm]?[jt]sx?$/u.test(p))
    .sort();
  const { fast } = partitionCore(paths);
  const tests = [...fast, ...scriptTests].sort();
  const suites: Suite[] = [
    { id: "actionlint", job: "static", command: ["actionlint", ...workflows] },
    { id: "typecheck", job: "static", command: ["mise", "run", "typecheck"] },
    { id: "lint", job: "static", command: ["mise", "run", "lint"] },
    { id: "format", job: "static", command: ["mise", "run", "format"] },
    { id: "verification", job: "static", files: scriptTests },
    ...fastCoreSuites(fast),
    ...projection.suites({ paths, tests }),
  ];
  const covered = suites.flatMap((s) => ("files" in s ? s.files : []));
  deepStrictEqual(covered.sort(), tests, "Incomplete or duplicate suite membership");
  ok(new Set(suites.map((s) => s.id)).size === suites.length, "Duplicate guarantee");
  return suites.map(compileStep);
}

export function piGraph(paths: readonly string[]): Step<string>[] {
  const { pi } = partitionCore(paths);
  const remaining = new Set(pi);
  function take(files: string[]) {
    for (const file of files) ok(remaining.delete(file), "Missing or duplicate Pi test " + file);
    return files;
  }
  const history = take([
    "workspaces/core/test/review/history.test.ts",
    "workspaces/core/test/review/resume.test.ts",
  ]);
  const cli = take([...corePartition.pi.files]);
  const suites: Suite<string>[] = [
    { id: "pi-history", job: "pi", workers: 2, files: history, durable: true },
    { id: "pi-cli", job: "pi", workers: suiteWorkers(3), files: cli },
    { id: "pi-review", job: "pi", workers: suiteWorkers(4), files: [...remaining] },
  ];
  const covered = suites.flatMap((s) => ("files" in s ? s.files : []));
  deepStrictEqual(covered.sort(), pi, "Incomplete or duplicate Pi suite membership");
  return suites.map(compileStep);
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
