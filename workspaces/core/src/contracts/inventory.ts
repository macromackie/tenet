import { Effect, Schema } from "effect";
import { bindRatchet } from "./adoption.ts";
import { Digest, fingerprint } from "../kernel/index.ts";
import { contractsError, invalid } from "./errors.ts";
import { Scope, Mode, Cell, Obligation, withSide } from "./obligation.ts";
import {
  authorityObligation,
  authorityPlan,
  type AuthorityPlan,
  PolicyChange,
} from "./authority.ts";
import { groupScopeLosses } from "./coverage.ts";
import { descendants } from "./projection.ts";
import { reshape } from "./reshape.ts";
import type { Project } from "./index.ts";
import { priorRolePaths, selectClauses, selection } from "./selection.ts";
import { subjects, type Subject } from "./subjects.ts";
import {
  requirements,
  adoptionChanges,
  reconcileCeilings,
  emit,
  type Selection,
  type Requirement,
} from "./requirements.ts";
import { compare, decode, distinctIds, encode, Text } from "./validate.ts";

export const Inventory = Schema.Struct({
  comparison: Schema.optionalKey(Schema.Literal("head-only")),
  baseSnapshot: Digest,
  basePolicy: Digest,
  snapshot: Digest,
  policy: Digest,
  scope: Scope,
  mode: Mode,
  omitted: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        cell: Cell,
        clause: Text,
        scope: Text,
        requirement: Digest,
        subjects: Schema.Array(Text).check(Schema.isMinLength(1)),
      }),
    ),
  ),
  items: Schema.Array(Obligation).check(Schema.makeFilter(distinctIds)),
  emptyReason: Schema.NullOr(Text),
  policyChanges: Schema.optionalKey(Schema.Array(PolicyChange)),
});
export type Inventory = Omit<typeof Inventory.Type, "items"> & {
  readonly items: readonly Obligation[];
};

type Requirements = Effect.Success<ReturnType<typeof requirements>>;

function affected(base: Requirements, head: Requirements, plan: AuthorityPlan) {
  const changed = new Set(plan.changes.map((c) => c.clause));
  const nominations = new Set<string>();
  for (const [key, rule] of [...base, ...head]) {
    if (base.get(key)?.revision === head.get(key)?.revision) continue;
    if (rule.contract) nominations.add(rule.contract.id);
    else changed.add(rule.clause);
  }
  const clauses = descendants(changed, plan.children);
  return (rule: Requirement) =>
    rule.contract ? nominations.has(rule.contract.id) : clauses.has(rule.clause);
}

type Subjects = ReturnType<typeof subjects>;

function subjectKey(item: Subject) {
  return JSON.stringify([item.subject, item.discovery ?? false]);
}

const ordinary = Effect.fn("tenet.contracts.ordinary")(function* (
  items: Selection,
  rule: Requirement,
  head: Subjects,
  base: Subjects,
  prior: Requirement | undefined,
) {
  const current = yield* head(rule, false);
  emit(items, rule, "head/head", current);
  if (!prior || rule.domain === "repository") return;
  const seen = new Set(current.map(subjectKey));
  const previous = yield* base(prior, false);
  const removed = previous.filter((item) => !seen.has(subjectKey(item)));
  emit(items, prior, "base/base", removed);
});

const comparePrior = Effect.fn("tenet.contracts.comparePrior")(function* (
  items: Selection,
  rule: Requirement,
  before: Subjects,
  after: Subjects,
  wide: boolean,
  preserve: boolean,
) {
  const prior = yield* before(rule, wide);
  const current = yield* after(rule, wide);
  emit(items, rule, "base/base", prior);
  emit(items, rule, "base/head", current);
  if (!preserve || !rule.path) return;

  const previous = prior.filter((s) => rule.applies(s.target));
  if (previous.length) {
    const surviving = new Set(current.map((s) => s.subject));
    emit(
      items,
      rule,
      "base/head",
      previous.filter((s) => !surviving.has(s.subject)),
    );
    return;
  }

  // An empty scope still has a prior requirement to account for.
  const policy = { ...rule, scope: "policy", applies: () => true };
  const subject = [{ subject: rule.clause, target: rule.path }];
  emit(items, policy, "base/base", subject);
  if (!current.some((s) => rule.applies(s.target))) emit(items, policy, "base/head", subject);
});

function priorCoverage(plan: AuthorityPlan) {
  const lost = new Set<string>();
  for (const change of plan.changes) {
    if (change.kind === "deleted" || change.lostSubjects.length) lost.add(change.clause);
  }
  for (const pack of plan.base.policy.packs) {
    if (!lost.has(pack.id)) continue;
    for (const rule of pack.rules) lost.add(rule.clause);
  }
  return lost;
}

const obligations = Effect.fn("tenet.contracts.obligations")(function* (
  project: Project,
  scope: Scope,
  paths: ReadonlySet<string> | null,
  plan: AuthorityPlan,
  mode: Mode,
  clauses: ReadonlySet<string> | undefined,
) {
  const base = yield* requirements(plan.base, clauses);
  const head = yield* requirements(plan.head, clauses);
  const changed = affected(base, head, plan);
  const before = subjects(project.base, paths);
  const after = subjects(project.head, paths);
  const wide = scope === "changed";
  const items: Selection = {
    items: plan.obligations.filter((item) => !clauses || clauses.has(item.clause)),
  };
  if (mode === "mechanical") items.omitted = [];
  const lost = priorCoverage(plan);
  const priorHead = subjects(project.head, priorRolePaths(paths, plan, clauses));
  for (const rule of base.values()) {
    if (!changed(rule)) continue;
    const preserve = lost.has(rule.clause);
    const current = rule.ceilingPolicy ? priorHead : after;
    yield* comparePrior(items, rule, before, current, wide || preserve, preserve);
  }
  for (const [key, rule] of head) {
    if (changed(rule)) {
      emit(items, rule, "head/base", yield* before(rule, wide));
      emit(items, rule, "head/head", yield* after(rule, wide));
    } else {
      yield* ordinary(items, rule, after, before, scope === "all" ? undefined : base.get(key));
    }
  }
  groupScopeLosses(project, plan, items);
  yield* bindRatchet(project, items.items);
  items.items = reconcileCeilings(plan, items.items).sort(order);
  return items;
});

function order(a: Obligation, b: Obligation) {
  return (
    compare(a.cell, b.cell) ||
    compare(a.clause, b.clause) ||
    compare(a.subject, b.subject) ||
    compare(a.scope, b.scope) ||
    compare(a.id, b.id)
  );
}

function comparisonGap(project: Project): Obligation {
  const clause = "universal@1#policy-authority";
  const identity = { cell: "head/head", clause, subject: ".", scope: "comparison" } as const;
  return {
    ...identity,
    id: fingerprint(identity),
    binding: { kind: "embedded", rule: clause },
    target: "tenet.toml",
    requirement: fingerprint({ comparison: "head-only", policy: project.head.policy.digest }),
  };
}

function explainEmpty(
  project: Project,
  scope: Scope,
  items: readonly Obligation[],
  omitted: Selection["omitted"],
  filtered: boolean,
) {
  if (items.length || omitted?.length) return null;
  if (filtered) return "No subjects match the selected clauses.";
  if (scope !== "changed") return null;
  return project.changes.length
    ? "No changed subjects match the governing policy."
    : "No changes since the base snapshot.";
}

function markComparison(project: Project, items: Obligation[]) {
  const gap = comparisonGap(project);
  const index = items.findIndex(
    (item) => item.clause === gap.clause && item.scope === "repository",
  );
  if (index === -1) items.push(gap);
  else items[index] = gap;
}

function validateMode(project: Project, scope: Scope, mode: Mode) {
  if (project.comparison === "head-only" && (mode !== "mechanical" || scope !== "all"))
    return invalid("Head-only checks require all subjects and mechanical mode");
  return Effect.void;
}

function addAdoptions(
  project: Project,
  plan: AuthorityPlan,
  items: Obligation[],
  filter?: ReadonlySet<string>,
) {
  if (filter && !filter.has("universal@1#policy-authority")) return [];
  const adoptions = adoptionChanges(project, items);
  for (const change of adoptions)
    items.push(authorityObligation(change, ".contracts/decisions.yaml", project));
  return [...plan.changes, ...adoptions];
}

function compiled(inventory: Inventory) {
  return encode(Inventory, inventory).pipe(
    Effect.map((result) => ({ ...result, items: result.items.map(withSide) })),
  );
}

export const compile = Effect.fn("tenet.contracts.compile")(function* (
  project: Project,
  scope: Scope,
  mode: Mode,
  clauses?: readonly string[],
) {
  yield* decode(Scope, scope);
  yield* decode(Mode, mode);
  yield* validateMode(project, scope, mode);
  if (mode === "reshape" && clauses) return yield* invalid("Reshape requires all clauses");
  if (mode === "reshape") return yield* compiled(yield* reshape(project.head, scope));
  const plan = yield* authorityPlan(project);
  const filter = yield* selectClauses(plan, clauses);
  const selected = yield* selection(project, scope, plan);
  const { items, omitted } = yield* obligations(
    project,
    selected.scope,
    selected.paths,
    plan,
    mode,
    filter,
  );
  if (project.comparison === "head-only") markComparison(project, items);
  const policyChanges = addAdoptions(project, plan, items, filter);
  const emptyReason = explainEmpty(project, scope, items, omitted, !!filter);
  const inventory: Inventory = {
    ...(project.comparison === "head-only" ? { comparison: project.comparison } : {}),
    baseSnapshot: project.base.snapshot.id,
    basePolicy: project.base.policy.digest,
    snapshot: project.head.snapshot.id,
    policy: project.head.policy.digest,
    scope: selected.scope,
    mode,
    items,
    ...(omitted?.length ? { omitted } : {}),
    emptyReason,
  };
  if (policyChanges.length) return yield* compiled({ ...inventory, policyChanges });
  return yield* compiled(inventory);
}, Effect.mapError(contractsError));
