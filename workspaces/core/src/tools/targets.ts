import { Effect, type Scope } from "effect";
import {
  exampleRule,
  ChecklistPlan,
  type Project,
  type Subject,
  type View,
} from "../contracts/index.ts";
import { type SandboxService, type Limits } from "../sandbox/index.ts";
import { directoryAliases, fingerprint, type Digest } from "../snapshot/index.ts";
import { invalid, validate, toolsError, type ToolsError } from "./errors.ts";
import { type Header, type Outcome, immutable } from "./receipt.ts";
import { dependent, header } from "./key.ts";
import { type Consumer, type ProbeTarget, type ProbeStore, Menu } from "./types.ts";
import {
  dependencies,
  type Use,
  type Requirements,
  withRequirements,
  predicates,
} from "./examples.ts";
import { containment, focused, hazardInvocation } from "./hazards.ts";
import { declaredInvocation } from "./declared.ts";
import { nativeInvocation } from "./native.ts";
import type { Invocation } from "./diagnostics.ts";
import { failureReason, unavailable, launch, prepare } from "./manifest.ts";
import { comparison, comparisonKey } from "./regressions.ts";
import { standards } from "./catalog.ts";
import { checks } from "./builtins.ts";
import { embedded } from "./embedded.ts";
import { exampleScope } from "./example-scope.ts";

type Context = {
  sandbox: SandboxService["Service"];
  project: Project;
  plan: ChecklistPlan;
  limits: Limits;
  store: ProbeStore;
};
type Work = {
  header: Omit<Header, "targets">;
  native: boolean;
  available: boolean;
  validate: () => Effect.Effect<void, ToolsError>;
  run: (subjects: readonly Subject[]) => Effect.Effect<Outcome, ToolsError>;
};
type Group = Work & { adapter: string; uses: Use[]; subjects: Map<string, Subject> };
export type Job = Work & {
  needs: Requirements;
  header: Header;
  subjects: readonly Subject[];
  target: ProbeTarget;
};

function add(groups: Map<Digest, Group>, work: Work, use: Use) {
  const group = groups.getOrInsertComputed(work.header.key, (): Group => ({
    ...work,
    adapter: work.header.adapter,
    uses: [],
    subjects: new Map(),
  }));
  group.uses.push(use);
  for (const s of use.subjects) group.subjects.set(s.id, s);
}

const internal = Effect.fnUntraced(function* (
  ctx: Context,
  view: View,
  use: Use,
  name: string,
): Effect.fn.Return<Work, ToolsError> {
  const { claim, subjects } = use;
  const changes = name === "universal@1#policy-authority" ? ctx.plan.changes : [];
  const problem = use.problem ?? null;
  const { project, plan } = ctx;
  const { cell } = claim;
  const rule = standards.flatMap((p) => p.rules).find((r) => r.clause === name);
  if (!rule) return yield* invalid("No embedded rule " + name);
  const builtin = checks.get(name);
  const prior = builtin?.regression
    ? yield* comparison({
        project,
        scope: plan.scope,
        cell,
        subjects,
        rule,
        paired: !!builtin.paired,
      }).pipe(Effect.mapError(toolsError))
    : null;
  const inputs = fingerprint([
    "embedded/4",
    project.comparisonGaps,
    prior && comparisonKey(project, prior),
    use.example ? [cell, [...use.example.files], [...use.example.gaps]] : null,
    problem,
    name,
    view.snapshot.id,
    view.policy.digest,
    claim.requirement,
    claim.subjects,
    changes,
  ]);
  return {
    header: header(name, inputs, ctx.limits),
    native: false,
    available: true,
    validate: () => Effect.void,
    run: (members) => embedded({ view, rule, subjects: members, changes, problem, prior }),
  };
});

type Execution = Effect.Effect<
  Effect.Success<ReturnType<typeof prepare>>,
  ToolsError | Effect.Error<ReturnType<typeof prepare>>,
  Scope.Scope
>;
type Inventory = Context & { native: Map<string, Execution> };

const external = Effect.fnUntraced(function* (
  ctx: Inventory,
  groups: Map<Digest, Group>,
  use: Use,
  invocation: Effect.Effect<Invocation, ToolsError>,
) {
  const { binding } = use.claim;
  const tool = binding.kind === "native" ? binding.tool : "declared";
  const root = ctx.project.revision.root;
  const task = Effect.flatMap(invocation, (inv) => {
    const links = tool === "declared" ? directoryAliases(inv.snapshot, inv.cwd) : [];
    const inputs = links.length ? { ...inv, files: [...inv.files, ...links].sort() } : inv;
    return prepare(ctx.sandbox, root, tool, inputs, ctx.limits);
  });
  const key = JSON.stringify([use.claim.cell, tool, use.subjects[0]?.target]);
  const result = yield* Effect.result(
    tool === "declared"
      ? task
      : ctx.native.getOrInsert(key, ctx.native.get(key) ?? (yield* Effect.cached(task))),
  );
  if (result._tag === "Failure") {
    const reason = failureReason(result.failure);
    const inputs = fingerprint(["unavailable/2", binding, use.subjects, reason]);
    add(
      groups,
      {
        header: header(tool, inputs, ctx.limits),
        native: true,
        available: false,
        validate: () => Effect.void,
        run: () => Effect.succeed(unavailable(result.failure)),
      },
      use,
    );
    return;
  }
  const exec = result.success;
  add(
    groups,
    {
      header: exec.header,
      native: true,
      available: true,
      validate: () => exec.prepared.validate().pipe(Effect.mapError((e) => invalid(e.message))),
      run: (subjects) => launch(exec, subjects, ctx.store, ctx.limits),
    },
    exec.inv.sources ? { ...use, sources: exec.inv.sources } : use,
  );
});

function views(project: Project, cell: Use["claim"]["cell"]) {
  const policy = cell.startsWith("base/") ? project.base : project.head;
  const code = cell.endsWith("/head") ? project.head : project.base;
  const view = { ...code, policy: policy.policy };
  return { policy, view };
}

const collect = Effect.fnUntraced(function* (ctx: Inventory, groups: Map<Digest, Group>, use: Use) {
  const { project } = ctx;
  const { claim, subjects } = use;
  const { cell, binding } = claim;
  const { policy, view } = views(project, cell);
  switch (binding.kind) {
    case "semantic":
      return;
    case "native":
      for (const item of subjects)
        yield* external(
          ctx,
          groups,
          { ...use, subjects: [item] },
          nativeInvocation(view, binding.tool, item),
        );
      return;
    case "declared":
      return yield* external(ctx, groups, use, declaredInvocation(project, claim, subjects));
    case "embedded":
      if (binding.rule === exampleRule) {
        const example = yield* exampleScope(view, subjects, project.comparisonGaps);
        use = { ...use, example };
      }
      add(groups, yield* internal(ctx, view, use, binding.rule), use);
      if (binding.rule === containment)
        for (const { subject, command } of focused(policy)) {
          const work = hazardInvocation(project, claim, subject, command);
          yield* external(ctx, groups, { claim, subjects: [subject], use: "required" }, work);
        }
  }
});

function reviewIndex(plan: ChecklistPlan) {
  const sets = new Map(plan.paths.map((s) => [s.id, new Set(s.paths)]));
  const reviews = new Map<string, Map<Digest, Digest[]>>();
  for (const claim of plan.claims) {
    if (claim.binding.kind !== "semantic" || claim.disposition !== "review") continue;
    const byScope = reviews.getOrInsertComputed(claim.cell, () => new Map());
    byScope.getOrInsertComputed(claim.governed, () => []).push(claim.id);
  }
  return (cell: string, sources: readonly string[]) => {
    const result: Digest[] = [];
    for (const [scope, claims] of reviews.get(cell) ?? []) {
      const paths = sets.get(scope);
      if (paths && sources.some((p) => paths.has(p))) result.push(...claims);
    }
    return result;
  };
}

function consumersFor(group: Group, target: Digest, reviews: ReturnType<typeof reviewIndex>) {
  const consumers = new Map<string, Consumer>();
  function link(claim: Digest, use: Consumer["use"], members: readonly Subject[]) {
    const id = claim + use;
    const seen = consumers.get(id)?.subjects ?? [];
    const subjects = [...new Set([...seen, ...members.map((m) => m.id)])].sort();
    consumers.set(id, { claim, target, subjects, use });
  }
  for (const { claim, subjects, use, sources } of group.uses) {
    link(claim.id, use, subjects);
    if (!sources) continue;
    for (const id of reviews(claim.cell, sources)) link(id, "context", subjects);
  }
  return [...consumers.values()];
}

function assemble(
  groups: Map<Digest, Group>,
  jobs: Map<Digest, Job>,
  consumers: Consumer[],
  reviews: ReturnType<typeof reviewIndex>,
) {
  const resolved = new Map<Digest, Digest>();
  const remaining = new Set(groups.keys());
  while (remaining.size) {
    let progress = false;
    for (const key of remaining) {
      const group = groups.get(key);
      if (!group) continue;
      const needs = dependencies(group, groups, resolved);
      if (!needs) continue;
      const dependsOn = [...needs.keys()].sort();
      const targets = [...group.subjects.keys()].sort();
      const body = dependent({ ...group.header, targets }, needs);
      const id = body.key;
      const required = group.uses.some((u) => u.claim.disposition !== "unaffected");
      const target = { id, key: id, tool: group.adapter, targets, required, dependsOn };
      const subjects = [...group.subjects.values()];
      jobs.set(id, {
        ...group,
        run: withRequirements(group.run, needs),
        needs,
        target,
        header: body,
        subjects,
      });
      consumers.push(...consumersFor(group, id, reviews));
      resolved.set(key, id);
      remaining.delete(key);
      progress = true;
    }
    if (!progress) return false;
  }
  return true;
}

export const inventory = Effect.fn("tenet.tools.inventory")(function* (
  ctx: Context,
): Effect.fn.Return<{ menu: Menu; jobs: Map<Digest, Job> }, ToolsError, Scope.Scope> {
  const plan = yield* validate(ChecklistPlan, ctx.plan);
  const groups = new Map<Digest, Group>();
  const inventory: Inventory = { ...ctx, plan, native: new Map() };
  for (const use of yield* predicates(plan)) yield* collect(inventory, groups, use);
  const jobs = new Map<Digest, Job>(),
    consumers: Consumer[] = [];
  if (!assemble(groups, jobs, consumers, reviewIndex(plan)))
    return yield* invalid("Cyclic probe dependencies");
  const targets = [...jobs.values()].map((j) => j.target).sort((a, b) => (a.id < b.id ? -1 : 1));
  consumers.sort((a, b) => (a.target + a.claim < b.target + b.claim ? -1 : 1));
  const digest = fingerprint(["menu/2", targets, consumers]);
  const menu = immutable(yield* validate(Menu, { targets, consumers, digest }));
  return { menu, jobs };
});
