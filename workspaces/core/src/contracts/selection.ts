import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { invalid, type ReadError } from "./errors.ts";
import type { Contract, Project, Scope, View } from "./index.ts";
import type { AuthorityPlan } from "./authority.ts";
import { descendants } from "./projection.ts";
import { source } from "./targets.ts";
import { ClauseId, decode } from "./validate.ts";
import { within } from "./subjects.ts";

type Paths = ReadonlySet<string> | null;
export const ClauseFilter = Schema.NonEmptyArray(ClauseId).check(Schema.isUnique());

export const selectClauses = Effect.fnUntraced(function* (
  plan: AuthorityPlan,
  clauses?: readonly string[],
) {
  if (clauses === undefined) return;
  const selected = yield* decode(ClauseFilter, clauses);
  const known = new Set<string>();
  if (plan.changes.length) known.add("universal@1#policy-authority");
  for (const { entries, policy } of [plan.base, plan.head]) {
    for (const id of entries.keys()) known.add(id);
    for (const pack of policy.packs) for (const rule of pack.rules) known.add(rule.clause);
  }
  for (const id of selected) {
    if (!known.has(id)) return yield* invalid("Unknown clause " + id);
  }
  return new Set<string>(selected);
});

type Selection = { scope: Scope; paths: Paths };

// Preserve every reclassified path during a scoped review without expanding
// the old policy's ceiling checks to unrelated files.
export function priorRolePaths(paths: Paths, plan: AuthorityPlan, clauses?: ReadonlySet<string>) {
  if (!paths || (clauses && !clauses.has("universal@1#policy-authority"))) return paths;
  const roles = plan.changes.find((c) => c.clause === "roles");
  return roles ? new Set([...paths, ...roles.lostSubjects]) : paths;
}

function resolverInput(path: string) {
  return /(?:^|\/)(?:tsconfig(?:\..+)?\.json|package\.json|pyproject\.toml|Cargo\.toml)$/u.test(
    path,
  );
}

const affected = Effect.fn("tenet.contracts.affected")(function* (
  project: Project,
  plan: AuthorityPlan,
) {
  const paths = new Set<string>();
  for (const change of project.changes) {
    paths.add(change.path);
    if (change.kind === "rename") paths.add(change.from);
  }
  if (!paths.size || (paths.size === 1 && paths.has("tenet.toml"))) return paths;
  if ([...paths].some(resolverInput)) return null;
  const views = [project.base, project.head];
  for (const view of views) {
    const packages = yield* view.runtime.run(view.graph.packages, ".");
    if (packages.value.gaps.length) return null;
  }
  const all = plan.candidates;
  if (all.every((path) => paths.has(path))) return null;
  return yield* projected(project, paths, plan, true);
});

const callersOf = Effect.fn("tenet.contracts.callersOf")(function* (
  paths: Set<string>,
  views: View[],
) {
  for (const path of paths) {
    if (!source.test(path)) continue;
    for (const view of views) {
      const { value: callers } = yield* view.runtime.run(view.graph.reverse, path);
      if (callers.gaps.length) return null;
      for (const caller of callers.value) paths.add(caller);
    }
  }
  return paths;
});

function topologySelected(paths: ReadonlySet<string>, { topology, root }: Contract) {
  return topology && paths.has(posix.join(root, topology));
}

function projectionRoots(project: Project, paths: ReadonlySet<string>, plan: AuthorityPlan) {
  const roots = new Set<string>();
  const revised = new Set(plan.changes.map((change) => change.clause));
  const edited = new Set(project.changes.map((change) => change.path));
  for (const index of [plan.base, plan.head]) {
    for (const [id, { clause, contract }] of index.entries) {
      if (clause.checkFiles?.some((path) => paths.has(path))) roots.add(id);
      if (topologySelected(paths, contract)) roots.add(id);
      if (!paths.has(contract.path)) continue;
      if (!edited.has(contract.path) || revised.has(id) || !plan.base.entries.has(id))
        roots.add(id);
    }
  }
  return roots;
}

const projected = Effect.fn("tenet.contracts.projected")(function* (
  project: Project,
  paths: Set<string>,
  plan: AuthorityPlan,
  includeCallers = false,
) {
  const views = [project.base, project.head];
  const roots = projectionRoots(project, paths, plan);
  if (!roots.size) return includeCallers ? yield* callersOf(paths, views) : paths;
  const selected = descendants(roots, plan.children);
  const predicates = new Set<(path: string) => boolean>();
  for (const id of selected) {
    for (const index of [plan.base, plan.head]) {
      const entry = index.entries.get(id);
      if (entry) predicates.add(entry.applies);
    }
  }
  const applies = [...predicates];
  for (const path of plan.candidates) {
    if (applies.some((matches) => matches(path))) paths.add(path);
  }
  return yield* callersOf(paths, views);
});

export const selection = Effect.fn("tenet.contracts.selection")(function* (
  project: Project,
  scope: Scope,
  plan: AuthorityPlan,
): Effect.fn.Return<Selection, ReadError> {
  if (scope === "all") return { scope, paths: null };

  const { runtime, snapshot } = project.head;
  const generated = (yield* runtime.run(snapshot.generated, ".")).value;
  // Git cannot establish a previous state for ignored inputs, including absent ones.
  if (scope === "changed")
    return { scope, paths: generated.length ? null : yield* affected(project, plan) };
  return yield* selectPaths(
    project,
    plan,
    scope,
    generated.map((item) => item.path),
  );
});

const selectPaths = Effect.fnUntraced(function* (
  project: Project,
  plan: AuthorityPlan,
  scope: readonly string[],
  generated: string[],
): Effect.fn.Return<Selection, ReadError> {
  const all = plan.candidates;
  const paths = new Set<string>();
  const roots = new Set<string>();
  for (const raw of scope) {
    const root = yield* project.head.snapshot.list.input(raw);
    const matches = all.filter((path) => within(path, root));
    if (generated.includes(root)) matches.push(root);
    if (!matches.length) return yield* invalid(`Unknown scope path ${root}`);
    roots.add(root);
    for (const path of matches) paths.add(path);
  }
  const [first, ...rest] = [...roots].sort();
  if (!first) return yield* invalid("Empty scope");
  const auxiliary = generated.some((path) => roots.has(path));
  const selected = auxiliary ? yield* callersOf(paths, [project.head]) : paths;
  return {
    scope: [first, ...rest],
    paths: selected ? yield* projected(project, selected, plan) : null,
  };
});
