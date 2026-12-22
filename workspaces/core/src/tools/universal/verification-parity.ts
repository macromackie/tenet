import { Effect } from "effect";
import { automation, type Automation } from "../../contracts/index.ts";
import { resolveCommand, task, type Command } from "../../graph/index.ts";
import type { Inspection, RegressionCheck } from "../inspection.ts";
import { fingerprint } from "../../snapshot/index.ts";

type WorkflowFacts = Automation["graph"]["workflows"][number];
const reproducibility = "Identical revisions can execute different code.";
const parity = "CI can succeed without exercising the local verification guarantees.";
const pinned = /^v?\d+\.\d+\.\d+(?:-[\w.]+)?$/u;
function pins(check: Inspection, { at, uses, inputs }: WorkflowFacts["actions"][number]) {
  if (!uses.startsWith("./") && !/(?:@[a-f\d]{40}|@sha256:[a-f\d]{64})$/iu.test(uses))
    check.fail(at, "Action lacks an immutable revision", reproducibility, uses.split("@")[0]);
  for (const [key, value] of Object.entries(inputs)) {
    if (!/^(?:(?:node|bun|python|deno|go|mise)-version|version|toolchain)$/u.test(key)) continue;
    if (typeof value === "string" && value.includes("${{")) {
      check.limitation(at.path + ": dynamic " + key);
      continue;
    }
    if (!pinned.test(String(value)))
      check.fail(at, "Unpinned " + key, reproducibility, uses + ":" + key);
  }
}

function install(check: Inspection, { argv, at }: Command) {
  const [tool, action] = argv;
  if (!tool || action !== "install" || !/^(bun|npm|pnpm|yarn)$/u.test(tool)) return;
  if (argv.includes("--frozen-lockfile") || argv.includes("--immutable")) return;
  check.fail(
    at,
    "Dependency installation permits lockfile drift",
    reproducibility,
    tool + ":install",
  );
}

function rootOf(data: Automation) {
  const mise = data.graph.tasks.get(task(".", "mise", "check"));
  return mise ?? data.graph.tasks.get(task(".", "package", "check"));
}

function invocation(data: Automation, cmd: Command) {
  const target = resolveCommand(data.graph, cmd);
  if (target && data.graph.commands.has(target)) return target;
  return;
}

function prerequisite(cmd: Command) {
  if (cmd.suppressed || (cmd.argv[0] === "test" && cmd.argv[1] === "$?")) return true;
  if (
    /^(?:then|fi|else|do|done|esac|in|continue|break|return|exit|local|export|unset|set|true|false|:|\{|\})$/u.test(
      cmd.argv[0] ?? "",
    )
  )
    return true;
  return /^(?:(?:bun|npm|pnpm|yarn) (?:ci|install)|mise (?:install|trust|run (?:build|setup|install))|cd|set|export|echo|unset)\b/u.test(
    cmd.argv.join(" "),
  );
}

type Run = ReturnType<Automation["graph"]["expand"]>[number];

// Sequential blocks add executions. Only one arm of a conditional can contribute.
function simultaneous(runs: Run[], depth = 0): Run[] {
  const result: Run[] = [];
  const groups = new Map<string, Map<number, Run[]>>();
  for (const run of runs) {
    const choice = run.branches[depth];
    if (!choice) result.push(run);
    else
      groups
        .getOrInsertComputed(choice.id, () => new Map())
        .getOrInsertComputed(choice.arm, () => [])
        .push(run);
  }
  for (const arms of groups.values()) {
    let longest: Run[] = [];
    for (const arm of arms.values()) {
      const path = simultaneous(arm, depth + 1);
      if (path.length > longest.length) longest = path;
    }
    result.push(...longest);
  }
  return result;
}

function guarantee(cmd: Command) {
  const context = cmd.context;
  if (!context) return "";
  return fingerprint([context.matrix, context.predicate, context.artifacts, context.runner]);
}

function equivalent(cmd: Command) {
  return fingerprint([cmd.cwd, cmd.argv]);
}

function shards(check: Inspection, runs: Command[]) {
  const jobs = runs.filter((c) => c.argv.includes("--job"));
  const at = runs[0]?.at ?? ".";
  if (!runs.some((c) => c.argv.includes("--reconcile")))
    check.fail(at, "Sharded plan lacks reconciliation", parity, "reconcile");
  if (!jobs.length) check.fail(at, "CI reconciles without executing the plan", parity, "jobs");
  const scheduled = new Set<string>();
  for (const cmd of jobs) {
    const name = cmd.argv[cmd.argv.indexOf("--job") + 1];
    if (!name) continue;
    const key = guarantee(cmd) + name;
    if (scheduled.has(key))
      check.fail(cmd.at, "CI repeats a verification shard", parity, "duplicate:" + name);
    scheduled.add(key);
  }
}

function compare(check: Inspection, data: Automation, root: string, workflows: WorkflowFacts[]) {
  let unresolved = false;
  function gap(reason: string) {
    unresolved = true;
    check.limitation(reason);
  }
  const options = { skip: prerequisite, gap };
  const expected = data.graph.expand(data.graph.commands.get(root) ?? [], { ...options, root });
  const scheduled = workflows.flatMap((w) => w.commands).filter((c) => !c.suppressed);
  const runs = scheduled.filter((c) => invocation(data, c) === root);
  if (runs.some((c) => c.argv.some((a) => /^--(?:job|reconcile|matrix)$/u.test(a)))) {
    shards(check, runs);
    return;
  }
  const actual = data.graph.expand(scheduled, options);
  reconcile(
    check,
    expected,
    actual,
    unresolved || workflows.some((w) => w.gaps.some((g) => g.includes("directory"))),
  );
}
function reconcile(check: Inspection, expected: Run[], actual: Run[], dynamic: boolean) {
  const selected = Map.groupBy(actual, equivalent);
  const missing: [Run, string][] = [];
  for (const [key, local] of Map.groupBy(expected, equivalent)) {
    const required = simultaneous(local);
    const jobs = Map.groupBy(selected.get(key) ?? [], guarantee);
    let count = 0;
    for (const group of jobs.values()) {
      const runs = simultaneous(group);
      count += runs.length;
      for (const duplicate of runs.slice(required.length)) {
        const paths = [runs[0], duplicate].map((run) => run?.trace.join(" → ")).join(" and ");
        check.fail(
          duplicate.at,
          "CI repeats a selected guarantee via " + paths,
          parity,
          "duplicate:" + key,
        );
      }
    }
    const absent = required[count];
    if (absent) missing.push([absent, key]);
  }
  for (const [cmd, key] of missing) {
    if (dynamic || actual.some((c) => c.argv.some((a) => a.includes("$")))) {
      check.limitation(cmd.at.path + ": dynamic CI selection");
      continue;
    }
    check.fail(cmd.at, "CI omits a check from " + cmd.at.path, parity, "missing:" + key);
  }
}

export const verificationParity: RegressionCheck = {
  inspect: Effect.fnUntraced(function* (check) {
    const data = yield* automation(check.ctx);
    const { workflows, tools } = data.graph;
    data.graph.gaps.filter((g) => /workflow|mise\.toml/u.test(g)).forEach((g) => check.gaps.add(g));
    if (!workflows.length) return;
    for (const workflow of workflows) {
      for (const action of workflow.actions) pins(check, action);
      for (const cmd of workflow.commands) install(check, cmd);
    }
    for (const [tool, value] of tools) {
      if (typeof value === "string" && !pinned.test(value))
        check.fail("mise.toml", "Unpinned tool " + tool, reproducibility, "tool:" + tool);
    }
    const root = rootOf(data);
    if (root) compare(check, data, root, workflows);
    else if (
      workflows.some((w) =>
        w.commands.some(
          (c) => c.argv[0] === "mise" && !resolveCommand(data.graph, c) && !prerequisite(c),
        ),
      )
    )
      check.limitation("Missing mise verification configuration");
  }),
  paired: Effect.fnUntraced(function* (check, prior) {
    const base = yield* automation(prior.base);
    const head = yield* automation(check.ctx);
    if (!rootOf(base) || !base.graph.workflows.length) return;
    if (!rootOf(head)) check.gaps.add("No resolved replacement for the previous check task");
    if (rootOf(head) && !head.graph.workflows.length && !head.graph.gaps.length)
      check.fail("mise.toml", "CI verification removed", parity, "removed");
  }),
};
