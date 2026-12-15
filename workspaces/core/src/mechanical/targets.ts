import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Effect, Schema } from "effect";
import * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { checkerSource, declaredPlan } from "./declared.ts";
import { checkError, invalid } from "./errors.ts";
import { pathDigest, planPaths } from "./paths.ts";
import type { Job } from "./index.ts";

type Context = { policy: C.Policy; basePolicy: C.Policy; policyChanges: readonly C.PolicyChange[] };
export type Subject = Context & { item: C.Obligation; view: C.View };

export const select = Effect.fnUntraced(function* (
  { project, inventory }: Job,
  item: C.Obligation,
) {
  const view = item.cell.endsWith("/base") ? project.base : project.head;
  const basePolicy = project.base.policy;
  let policy = item.cell.startsWith("base/") ? basePolicy : project.head.policy;
  if (inventory.mode === "reshape" && inventory.policy !== policy.digest)
    policy = yield* C.reshapePolicy(policy);
  return { item, view, policy, basePolicy, policyChanges: inventory.policyChanges ?? [] };
});

export function analysis(subject: Subject, read: K.Reader): C.Analysis & Context {
  const { snapshot, graph } = subject.view;
  const { policy, basePolicy, policyChanges } = subject;
  return { snapshot, graph, policy, basePolicy, policyChanges, read };
}

export function query<I extends K.Json, O extends K.Json, E>(
  view: C.View,
  name: string,
  input: I,
  operations: Pick<K.Query<I, O, E>, "kind" | "evaluate" | "output" | "reusable" | "incremental">,
) {
  const q: K.Query<I, O, E> = {
    ...operations,
    name: "mechanical." + name,
    version: name === "manifest" ? 4 : name === "embedded" ? 2 : 3,
    input(raw) {
      if (!isDeepStrictEqual(raw, input))
        return Effect.fail(new K.QueryInvalidError({ message: "Unexpected query input" }));
      return Effect.succeed(input);
    },
  };
  return view.runtime.run(q, input);
}

export type Member = { item: C.Obligation; plan: K.Trace<C.Invocation> };
type Checker = NonNullable<Effect.Success<ReturnType<typeof checkerSource>>>;
export type Target = {
  tool: C.Tool | "declared";
  view: C.View;
  invocation: C.Invocation & { checker?: Checker["provenance"] };
  members: Member[];
  checker: Checker | undefined;
  hazardEntries?: ReadonlyMap<string, string>;
  onStart?: Effect.Effect<void>;
};

const planSchema = Schema.Struct({
  argv: C.Argv,
  cwd: Schema.String,
  files: Schema.Array(Schema.String),
});
const decodePlan = K.decodeSchema(planSchema);

const decodeInvocation = Effect.fnUntraced(function* (raw: unknown, snapshot: C.View["snapshot"]) {
  const plan = yield* decodePlan(raw);
  const cwd = yield* snapshot.exists.input(plan.cwd);
  const files = yield* planPaths(snapshot, plan.files);
  return { argv: plan.argv, cwd, files };
});

function workspacePlan({ inventory }: Job) {
  return (
    inventory.scope === "all" &&
    inventory.items.some((i) => i.binding.kind === "native" && i.binding.tool === "oxfmt")
  );
}

export const commandTarget = Effect.fn("tenet.mechanical.plan")(function* (
  job: Job,
  subject: Subject,
) {
  const { view, item, policy } = subject;
  const { binding } = item;
  if (binding.kind !== "native" && binding.kind !== "declared")
    return yield* invalid("Expected a command binding");
  const tool = binding.kind === "native" ? binding.tool : "declared";
  yield* Effect.annotateCurrentSpan({ check: item.clause, tool, obligation: item.id });
  const workspace = workspacePlan(job);
  const plan = yield* query(
    view,
    "plan",
    { ...item, policy: policy.digest, workspace },
    {
      kind: "input",
      evaluate: Effect.fnUntraced(function* (read: K.Reader) {
        const ctx = analysis(subject, read);
        if (binding.kind === "declared") return yield* declaredPlan(ctx, item, binding.command);
        return yield* job.analyzers.plan({ ...ctx, workspace }, item);
      }, Effect.mapError(checkError)),
      output: (raw) => decodeInvocation(raw, view.snapshot),
    },
  );
  yield* Effect.annotateCurrentSpan("reused", plan.reused);
  const source = item.cell.startsWith("base/") ? job.project.base : job.project.head;
  const checker = tool === "declared" ? yield* checkerSource(source, plan.value, item) : undefined;
  let invocation: Target["invocation"] = plan.value;
  if (job.inventory.scope !== "all" && (tool === "cargo" || tool === "clippy")) {
    invocation = selectPackage(invocation, item.target);
  }
  if (checker) {
    const files = Object.freeze(
      [...new Set([...plan.value.files, ...checker.entries.keys()])].sort(),
    );
    invocation = { ...plan.value, files, checker: checker.provenance };
  }
  yield* Effect.annotateCurrentSpan("status", "planned");
  return { tool, view, invocation, members: [{ item, plan }], checker } satisfies Target;
});

export function commandKey(invocation: Target["invocation"]) {
  return { ...invocation, files: pathDigest(invocation.files) };
}

export function groupTargets(job: Job, targets: readonly Target[]) {
  const groups = new Map<K.Digest, Target>();
  for (const target of targets) {
    const { view, tool, invocation } = target;
    const id = K.fingerprint({
      base: view === job.project.base,
      tool,
      invocation: commandKey(invocation),
    });
    const group = groups.get(id);
    if (group) group.members.push(...target.members);
    else groups.set(id, { ...target, members: [...target.members] });
  }
  return groups.values();
}

function selectPackage(invocation: C.Invocation, target: string): C.Invocation {
  const [name, action, ...args] = invocation.argv;
  if (!action || !args.includes("--workspace")) return invocation;
  const manifest = posix.relative(invocation.cwd, posix.join(target, "Cargo.toml"));
  const options = args.filter((arg) => arg !== "--workspace");
  return { ...invocation, argv: [name, action, "--manifest-path", manifest, ...options] };
}
