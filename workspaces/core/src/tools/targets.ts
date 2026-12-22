import { Effect, type Scope } from "effect";
import { exampleRule, ChecklistPlan, type Project, type Subject } from "../contracts/index.ts";
import { type SandboxService, type Limits } from "../sandbox/index.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { invalid, validate, type ToolsError } from "./errors.ts";
import { type Header, type Outcome, type ProbeReceipt, immutable } from "./receipt.ts";
import { dependent, header } from "./key.ts";
import { type Consumer, type ProbeTarget, type ProbeStore, Menu } from "./types.ts";
import { bindRequirements, type ProbeRequirements, type Use } from "./requirements.ts";
import { containment, focused, hazardInvocation } from "./hazards.ts";
import { declaredInvocation } from "./declared.ts";
import { nativeInvocation } from "./native.ts";
import type { Invocation } from "./diagnostics.ts";
import { externalWork, mount } from "./external.ts";
import { failureReason, unavailable, prepare } from "./manifest.ts";
import { embeddedWork } from "./embedded.ts";
import { checks } from "./catalog.ts";
import { exampleScope } from "./example-scope.ts";

export type ProbeInputs = {
  project: Project;
  plan: ChecklistPlan;
  limits: Limits;
  store: ProbeStore;
  embeddedOnly?: boolean;
};
type Context = ProbeInputs & { sandbox: SandboxService["Service"] };
type Work = {
  header: Omit<Header, "targets">;
  native: boolean;
  available: boolean;
  validate: (receipt?: ProbeReceipt) => Effect.Effect<void, ToolsError>;
  run: (subjects: readonly Subject[]) => Effect.Effect<Outcome, ToolsError>;
};
type Group = { work: Work; uses: Use[]; subjects: Map<string, Subject> };
export type Job = Work & {
  remote: boolean;
  requirements: ProbeRequirements;
  header: Header;
  subjects: readonly Subject[];
  target: ProbeTarget;
};

const predicates = Effect.fnUntraced(function* (plan: ChecklistPlan) {
  const sets = new Map(plan.sets.map((s) => [s.id, s.members]));
  const examples = plan.claims.some(
    (c) => c.clause === exampleRule && c.disposition !== "unaffected",
  );
  const result: Use[] = [];
  for (const claim of plan.claims) {
    if (claim.disposition === "unaffected" && !examples) continue;
    const subjects = sets.get(claim.subjects);
    if (!subjects) return yield* invalid("Missing subjects");
    if (!subjects.length && claim.quantifier === "each") continue;
    const problem = discoveryGap({ claim, subjects });
    result.push({ claim, subjects, use: "predicate", problem });
  }
  return result;
});

function discoveryGap({ claim, subjects }: Pick<Use, "claim" | "subjects">) {
  if (claim.disposition !== "gap" || subjects.some((s) => s.gap === claim.reason)) return null;
  return claim.reason ?? "Incomplete discovery";
}

type RequestedWork = { work: Work; use: Use };
type Groups = Map<Digest, Group>;
function share({ groups, work, use }: RequestedWork & { groups: Groups }) {
  const group = groups.getOrInsertComputed(work.header.key, (): Group => ({
    work,
    uses: [],
    subjects: new Map(),
  }));
  group.uses.push(use);
  for (const subject of use.subjects) group.subjects.set(subject.id, subject);
}

type Execution = Effect.Effect<
  Effect.Success<ReturnType<typeof prepare>>,
  ToolsError | Effect.Error<ReturnType<typeof prepare>>,
  Scope.Scope
>;
type Inventory = Context & { native: Map<string, Execution> };

type Request = { ctx: Inventory; use: Use };
type ExternalRequest = Request & { invocation: Effect.Effect<Invocation, ToolsError> };

const external = Effect.fnUntraced(function* ({
  ctx,
  use,
  invocation,
}: ExternalRequest): Effect.fn.Return<RequestedWork, ToolsError, Scope.Scope> {
  const { binding, cell } = use.claim;
  const tool = binding.kind === "native" ? binding.tool : "declared";
  let task: Execution = Effect.flatMap(invocation, (inv) => mount({ ctx, inv, tool }));
  if (tool !== "declared") {
    const key = JSON.stringify([cell, tool, use.subjects[0]?.target]);
    const cached = ctx.native.get(key);
    if (cached) task = cached;
    else {
      task = yield* Effect.cached(task);
      ctx.native.set(key, task);
    }
  }
  const result = yield* Effect.result(task);
  if (result._tag === "Failure") {
    const reason = failureReason(result.failure);
    const inputs = fingerprint(["unavailable/2", binding, use.subjects, reason]);
    const work = {
      header: header(tool, inputs, ctx.limits),
      native: true,
      available: false,
      validate: () => Effect.void,
      run: () => Effect.succeed(unavailable(result.failure)),
    };
    return { work, use };
  }
  const exec = result.success;
  const work = yield* externalWork({ ctx, exec, use });
  if (exec.inv.sources) use = { ...use, sources: exec.inv.sources };
  return { work, use };
});

function views({ project, cell }: { project: Project; cell: Use["claim"]["cell"] }) {
  const policy = cell.startsWith("base/") ? project.base : project.head;
  const code = cell.endsWith("/head") ? project.head : project.base;
  const view = { ...code, policy: policy.policy };
  return { policy, view };
}

const requestedWork = Effect.fnUntraced(function* ({ ctx, use }: Request) {
  const { project } = ctx;
  const { claim, subjects } = use;
  const { cell, binding } = claim;
  const { policy, view } = views({ project, cell });
  const requests: RequestedWork[] = [];
  switch (binding.kind) {
    case "semantic":
      return requests;
    case "native":
      for (const item of subjects) {
        const invocation = nativeInvocation(view, binding.tool, item);
        requests.push(yield* external({ ctx, use: { ...use, subjects: [item] }, invocation }));
      }
      return requests;
    case "declared": {
      const invocation = declaredInvocation(project, claim, subjects);
      return [yield* external({ ctx, use, invocation })];
    }
    case "embedded": {
      if (binding.rule === exampleRule) {
        const example = yield* exampleScope({
          view,
          subjects,
          comparisonGaps: project.comparisonGaps,
        });
        use = { ...use, example };
      }
      const work = yield* embeddedWork({ ctx, view, use, name: binding.rule });
      requests.push({ work, use });
      if (binding.rule !== containment || ctx.embeddedOnly) return requests;
      for (const { subject, command } of focused(policy)) {
        const invocation = hazardInvocation(project, claim, subject, command);
        const test: Use = { claim, subjects: [subject], use: "required" };
        requests.push(yield* external({ ctx, use: test, invocation }));
      }
      return requests;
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
  return ({ cell, sources }: { cell: string; sources: readonly string[] }) => {
    const result: Digest[] = [];
    for (const [scope, claims] of reviews.get(cell) ?? []) {
      const paths = sets.get(scope);
      if (paths && sources.some((p) => paths.has(p))) result.push(...claims);
    }
    return result;
  };
}

type Consumers = { group: Group; target: Digest; reviews: ReturnType<typeof reviewIndex> };
function consumersFor({ group, target, reviews }: Consumers) {
  const consumers = new Map<string, Consumer>();
  type Link = { claim: Digest; use: Consumer["use"]; subjects: readonly Subject[] };
  function link({ claim, use, subjects: members }: Link) {
    const id = claim + use;
    const seen = consumers.get(id)?.subjects ?? [];
    const subjects = [...new Set([...seen, ...members.map((m) => m.id)])].sort();
    consumers.set(id, { claim, target, subjects, use });
  }
  for (const { claim, subjects, use, sources } of group.uses) {
    link({ claim: claim.id, use, subjects });
    if (!sources) continue;
    for (const id of reviews({ cell: claim.cell, sources }))
      link({ claim: id, use: "context", subjects });
  }
  return [...consumers.values()];
}

// Only the host can bind external IDs into containment and example keys.
function hostRules(project: Project, uses: Use[]) {
  const rules = new Set<string>();
  const external = uses.some(({ claim }) => ["native", "declared"].includes(claim.binding.kind));
  for (const { claim } of uses) {
    if (claim.binding.kind !== "embedded" || claim.binding.rule !== containment) continue;
    const { policy } = views({ project, cell: claim.cell });
    if (!focused(policy).next().done) rules.add(containment);
  }
  if (external || rules.size) rules.add(exampleRule);
  return rules;
}

// Examples read per-subject inspections left by batched checks in the same process.
function colocate(job: Job, jobs: Map<Digest, Job>) {
  if (job.remote || !job.requirements.example) return;
  for (const id of job.target.dependsOn) {
    const prior = jobs.get(id);
    if (!prior) continue;
    const rule = checks.get(prior.target.tool)?.rule;
    if (rule && ["file", "symbol", "package"].includes(rule.domain)) prior.remote = false;
  }
}

type JobRequest = { group: Group; requirements: ProbeRequirements; local: Set<string> };
function executableJob({ group, requirements, local }: JobRequest): Job {
  const targets = [...group.subjects.keys()].sort();
  const header = dependent({ ...group.work.header, targets }, requirements.subjects);
  const { key: id, adapter: tool } = header;
  const dependsOn = [...requirements.subjects.keys()].sort();
  const required = group.uses.some(({ claim }) => claim.disposition !== "unaffected");
  const target = { id, key: id, tool, targets, required, dependsOn };
  return {
    ...group.work,
    remote: !group.work.native && !local.has(tool),
    header,
    target,
    requirements,
    subjects: [...group.subjects.values()],
  };
}

type Assembly = { groups: Groups; plan: ChecklistPlan; local: Set<string> };
const assemble = Effect.fnUntraced(function* ({ groups, plan, local }: Assembly) {
  const reviews = reviewIndex(plan);
  const jobs = new Map<Digest, Job>();
  const consumers: Consumer[] = [];
  // A group's final target ID includes the IDs of its prerequisites.
  const resolved = new Map<Digest, Digest>();
  const pending = new Map(groups);
  while (pending.size) {
    const before = pending.size;
    for (const [key, group] of pending) {
      const requirements = bindRequirements({ group, groups, resolved });
      if (!requirements) continue;
      const job = executableJob({ group, requirements, local });
      const target = job.target.id;
      colocate(job, jobs);
      jobs.set(target, job);
      consumers.push(...consumersFor({ group, target, reviews }));
      resolved.set(key, target);
      pending.delete(key);
    }
    if (pending.size === before) return yield* invalid("Cyclic probe dependencies");
  }
  return { jobs, consumers };
});

export const inventory = Effect.fn("tenet.tools.inventory")(function* (
  ctx: Context,
): Effect.fn.Return<{ menu: Menu; jobs: Map<Digest, Job> }, ToolsError, Scope.Scope> {
  const plan = yield* validate(ChecklistPlan, ctx.plan);
  const groups = new Map<Digest, Group>();
  const inventory: Inventory = { ...ctx, plan, native: new Map() };
  const uses = yield* predicates(plan);
  const local = hostRules(ctx.project, uses);
  for (const use of uses) {
    if (ctx.embeddedOnly && use.claim.binding.kind !== "embedded") continue;
    const requests = yield* requestedWork({ ctx: inventory, use });
    for (const request of requests) {
      if (ctx.embeddedOnly && local.has(request.work.header.adapter)) continue;
      share({ groups, ...request });
    }
  }
  const { jobs, consumers } = yield* assemble({ groups, plan, local });
  const targets = [...jobs.values()].map((j) => j.target).sort((a, b) => (a.id < b.id ? -1 : 1));
  consumers.sort((a, b) => (a.target + a.claim < b.target + b.claim ? -1 : 1));
  const digest = fingerprint(["menu/2", targets, consumers]);
  const menu = immutable(yield* validate(Menu, { targets, consumers, digest }));
  return { menu, jobs };
});
