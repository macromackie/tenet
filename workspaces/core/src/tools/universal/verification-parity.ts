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
  if (cmd.suppressed) return true;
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

function unresolved(check: Inspection, cmd: Command, key: string | undefined, seen: Set<string>) {
  if (key && seen.has(key)) {
    check.limitation(cmd.at.path + ": recursive task " + key);
    return true;
  }
  if (!key && cmd.argv[0] === "mise" && cmd.argv[1] === "run") {
    check.limitation(cmd.at.path + ": unresolved mise task in " + cmd.cwd);
    return true;
  }
  return false;
}

function exhausted(remaining: number, depth: number) {
  return remaining < 0 || depth > 64;
}
function atInvocation(cmd: Command) {
  return (child: Command) => ({
    ...child,
    ...(cmd.context && { at: cmd.at, context: cmd.context }),
  });
}

function expand(
  check: Inspection,
  data: Automation,
  commands: Command[],
  seen = new Set<string>(),
  budget = { remaining: 32768 },
): Command[] {
  const result: Command[] = [];
  for (const cmd of commands) {
    if (exhausted(--budget.remaining, seen.size)) {
      check.limitation(cmd.at.path + ": task expansion limit");
      break;
    }
    if (prerequisite(cmd)) continue;
    const key = invocation(data, cmd);
    if (unresolved(check, cmd, key, seen)) continue;
    if (!key) {
      result.push(cmd);
      continue;
    }
    const nested = data.graph.commands.get(key);
    if (nested?.length)
      result.push(
        ...expand(check, data, nested, new Set([...seen, key]), budget).map(atInvocation(cmd)),
      );
    else result.push(cmd);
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
  const expected = expand(check, data, data.graph.commands.get(root) ?? [], new Set([root]));
  const scheduled = workflows.flatMap((w) => w.commands).filter((c) => !c.suppressed);
  const runs = scheduled.filter((c) => invocation(data, c) === root);
  if (runs.some((c) => c.argv.some((a) => /^--(?:job|reconcile|matrix)$/u.test(a)))) {
    shards(check, runs);
    return;
  }
  const actual = expand(check, data, scheduled);
  reconcile(
    check,
    expected,
    actual,
    workflows.some((w) => w.gaps.some((g) => g.includes("directory"))),
  );
}
function scheduledCounts(check: Inspection, actual: Command[], counts: Map<string, number>) {
  const expectedCounts = new Map(counts);
  const contexts = new Map<string, number>();
  for (const cmd of actual.filter((c) => !c.suppressed)) {
    const key = equivalent(cmd);
    const count = counts.get(key);
    if (count === undefined) continue;
    const context = key + guarantee(cmd);
    const repeated = contexts.get(context) ?? 0;
    contexts.set(context, repeated + 1);
    if (repeated >= (expectedCounts.get(key) ?? 0))
      check.fail(cmd.at, "CI repeats a selected guarantee", parity, "duplicate:" + key);
    counts.set(key, count - 1);
  }
}
function reconcile(check: Inspection, expected: Command[], actual: Command[], dynamic: boolean) {
  const counts = new Map<string, number>();
  for (const cmd of expected) {
    const key = equivalent(cmd);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  scheduledCounts(check, actual, counts);
  for (const cmd of expected) {
    const key = equivalent(cmd);
    if ((counts.get(key) ?? 0) <= 0) continue;
    if (dynamic || actual.some((c) => c.argv.some((a) => a.includes("$")))) {
      check.limitation(cmd.at.path + ": dynamic CI selection");
      continue;
    }
    check.fail(cmd.at, "CI omits a check from " + cmd.at.path, parity, "missing:" + key);
    counts.set(key, 0);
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
