import { posix } from "node:path";
import { Effect } from "effect";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { invalid } from "./errors.ts";
import { compare } from "./validate.ts";
import { ceilingRule, measure, production } from "./adoption.ts";
import { calculateRatchet, history, type SizeSubject, type Sizes } from "./ratchet.ts";
import type { Context } from "./comparison.ts";
import type { Cell, Subject, SubjectSet } from "./bindings.ts";
import type { Project, View } from "./project.ts";
import type { Policy, Rule } from "./policy.ts";
import {
  applies,
  executionTargets,
  source,
  projectedTargets,
  included,
  packageId,
  pathVectors,
  compilerDependencies,
} from "./targets.ts";
import { exampleCoverage } from "./example-coverage.ts";
import { enforcementClaims } from "./enforcement.ts";
import { explicitRoles } from "./config.ts";
import { readGeneratedPatterns, roleAssignment } from "../graph/index.ts";

export function intern(sets: Map<Digest, SubjectSet>) {
  const ids = new Map<readonly Subject[], Digest>();
  return Effect.fnUntraced(function* (subjects: readonly Subject[]) {
    const existing = ids.get(subjects);
    if (existing) return existing;
    const members = subjects.toSorted((a, b) => compare(a.id, b.id));
    for (let i = 1; i < members.length; i++) {
      const prior = members[i - 1];
      if (prior && prior.id === members[i]?.id)
        return yield* invalid("Duplicate subject " + prior.id);
    }
    Object.freeze(members);
    const id = fingerprint(["subjects/2", members]);
    sets.set(id, { id, members });
    ids.set(subjects, id);
    return id;
  });
}

export function subject(id: string, path: string | null, target: string, role: string): Subject {
  return { id, path, target, role, symbol: null, ratchet: null, gap: null };
}

function membership(policy: Policy) {
  return {
    roles: explicitRoles(policy.config?.roles),
    paths: pathVectors(),
    subjects: new Map<string, Subject>(),
    vectors: new Map<readonly string[], readonly Subject[]>(),
  };
}
const memberships = new WeakMap<View["graph"], WeakMap<Policy, ReturnType<typeof membership>>>();

export const pathsFor = Effect.fnUntraced(function* (
  view: View,
  policy: Policy,
  paths: readonly string[],
) {
  const policies = memberships.getOrInsertComputed(view.graph, () => new WeakMap());
  const pool = policies.getOrInsertComputed(policy, membership);
  const vector = pool.paths(paths);
  const known = pool.vectors.get(vector);
  if (known) return known;
  const result: Subject[] = [];
  let generated: readonly string[] | undefined;
  for (const path of vector) {
    const existing = pool.subjects.get(path);
    if (existing) {
      result.push(existing);
      continue;
    }
    const assignment = yield* view.graph.role(path);
    const override = pool.roles(path)[0];
    let role = override ?? assignment.value.role;
    if (!override && assignment.value.source === "explicit") {
      generated ??= [
        "**/generated/**",
        "**/__generated__/**",
        ...(yield* readGeneratedPatterns(view.snapshot)),
      ];
      const source = yield* view.graph.source(path);
      role = roleAssignment(path, source.value ?? "", generated).role;
    }
    const item = { ...subject(path, path, path, role), gap: assignment.gaps[0] ?? null };
    result.push(pool.subjects.getOrInsert(path, Object.freeze(item)));
  }
  return pool.vectors.getOrInsert(vector, Object.freeze(result));
});

const ceilings = Effect.fnUntraced(function* (
  project: Project,
  policy: Policy,
  view: View,
  rule: Rule,
) {
  const { current, match } = yield* measurements(project, policy, view, rule);
  const members: Subject[] = [];
  for (const rows of current.files.values()) {
    for (const row of rows) {
      if (row.nominal === (rule.domain === "file" ? 300 : 50)) members.push(sizeMember(row, match));
    }
  }
  for (const path of current.gaps)
    members.push({
      ...subject(path, path, path, "production"),
      gap: "Incomplete measurement: " + path,
    });
  return { members, paths: [...current.files.keys(), ...current.gaps] };
});

const targets = Effect.fnUntraced(function* (
  view: View,
  policy: Policy,
  rule: Rule,
  scope?: ReadonlySet<string>,
) {
  const all = view.snapshot.glob("**/*");
  const tool = rule.tool ?? "tsc";
  const paths: string[] = [],
    members: Subject[] = [];
  const projected = projectedTargets(view, tool, scope);
  for (const { root, config, paths: files } of executionTargets(tool, all).values()) {
    const inputs = projected?.get(root)?.paths ?? files;
    const file = config ? posix.join(root, config) : null;
    const extra = yield* compilerDependencies(view, tool, file);
    if (!included(scope, inputs, file, extra)) continue;
    const candidates = yield* pathsFor(view, policy, files);
    const eligible = candidates.filter((m) => tool === "tsc" || m.role !== "generated");
    if (!eligible.length) continue;
    paths.push(...eligible.map((m) => m.target));
    if (file) paths.push(file, ...extra);
    members.push(subject(packageId(!!rule.tool, root, view, file), file, root, "package"));
  }
  return { members, paths };
});

const contracts = Effect.fnUntraced(function* (view: View, policy: Policy, rule: Rule) {
  if (rule.clause === "universal@2#canonical-example-coverage") {
    const { scopes, gap } = yield* exampleCoverage(view, policy);
    const members = scopes.map(({ root, target, path, nominated }) => ({
      ...subject(JSON.stringify([root, target]), path, target, "coverage"),
      nominated,
    }));
    return { members, paths: scopes.flatMap((s) => s.paths), gap };
  }
  if (rule.clause === "universal@2#verifiable-enforcement") {
    const members = policy.contracts
      .filter((c) => enforcementClaims(c).length)
      .map((c) => subject(c.id, c.path, c.path, "contract"));
    return { members, paths: view.snapshot.glob("**/*") };
  }
  const members: Subject[] = [];
  for (const c of policy.contracts) {
    if (!c.example) continue;
    const path = posix.join(c.root, c.example);
    members.push(subject(c.id, path, path, "example"));
  }
  return { members, paths: members.map((m) => m.target) };
});

export const select = Effect.fnUntraced(function* (
  project: Project,
  cell: Cell,
  rule: Rule,
  scope?: ReadonlySet<string>,
) {
  const view = cell.endsWith("/head") ? project.head : project.base;
  const policy = cell.startsWith("head/") ? project.head.policy : project.base.policy;
  const all = view.snapshot.glob("**/*");
  if (ceilingRule(rule.clause)) return yield* scopedCeilings(project, policy, view, rule, scope);
  if (rule.domain === "package") return yield* targets(view, policy, rule, scope);
  if (rule.domain === "contract") return yield* contracts(view, policy, rule);
  if (rule.domain === "component") {
    const groups = yield* view.graph.runtimeComponents(".");
    const members = groups.value.map((group) =>
      subject(JSON.stringify(group), group[0] ?? null, group[0] ?? ".", "component"),
    );
    return { members, paths: all.filter((p) => source.test(p)), gap: groups.gaps[0] };
  }
  if (rule.domain === "repository")
    return { members: [subject(".", null, ".", "repository")], paths: all };
  const paths = all.filter((path) => applies(rule.clause, path));
  if (rule.clause.startsWith("typescript@2#")) {
    const selected = scope ? paths.filter((path) => scope.has(path)) : paths;
    const candidates = yield* pathsFor(view, policy, selected);
    const eligible = candidates.filter((m) => m.role === "production").map((m) => m.target);
    return { members: yield* pathsFor(view, policy, eligible), paths: eligible };
  }
  return { members: yield* pathsFor(view, policy, paths), paths };
});

const scopedCeilings = Effect.fnUntraced(function* (
  project: Project,
  policy: Policy,
  view: View,
  rule: Rule,
  scope?: ReadonlySet<string>,
) {
  if (scope && !(yield* production(view, policy, [...scope])).size)
    return { members: [], paths: [] };
  const result = yield* ceilings(project, policy, view, rule);
  if (!scope) return result;
  return {
    members: result.members.filter((m) => m.path && scope.has(m.path)),
    paths: result.paths.filter((p) => scope.has(p)),
  };
});

export function localRule(rule: Rule) {
  return (
    ceilingRule(rule.clause) || ["oxfmt", "rustfmt", "oxlint", "ruff"].includes(rule.tool ?? "")
  );
}

function includesExample(ctx: Context) {
  return ctx.project.head.policy.contracts.some(
    (c) => c.example && ctx.impact.paths.has(posix.join(c.root, c.example)),
  );
}

export const selection = Effect.fnUntraced(function* (
  ctx: Context,
  cell: Cell,
  rule: Rule,
  force: boolean,
) {
  const change = ctx.impact;
  if (change.empty && !force) return { paths: [], members: [] };
  const broad =
    force || change.full || change.settings.length || change.removed.length || includesExample(ctx);
  const paths = localRule(rule) ? change.ordinary : change.consumers;
  return yield* select(ctx.project, cell, rule, broad ? undefined : paths);
});

type Measurements = {
  authority: string | undefined;
  root: string | undefined;
  base: Sizes | null;
  seed: Sizes | null;
  scoped: Sizes;
};
function sizeMember(
  row: SizeSubject,
  { root, authority, seed, base, scoped }: Measurements,
): Subject {
  const item = subject(row.subject, row.path, row.path, "production");
  const symbol = row.nominal === 50 ? row.subject : null;
  if (!authority || root === undefined || (root && !row.path.startsWith(root + "/")))
    return { ...item, symbol };
  const ratchet = calculateRatchet({
    nominal: row.nominal,
    actual: row.lines,
    authority,
    role: "production",
    role_reason: row.reason,
    ...history(row, seed, base, scoped),
  });
  const gap = ratchet.outcome === "unverified" ? "Missing ceiling history: " + row.subject : null;
  return { ...item, symbol, ratchet, gap };
}

function allowed(policy: Policy, rule: Rule) {
  const record = policy.ceiling_ratchet;
  if (record?.rules.some((r) => r === rule.clause)) return record.authority;
  return undefined;
}

const measurements = Effect.fnUntraced(function* (
  project: Project,
  policy: Policy,
  view: View,
  rule: Rule,
) {
  const record = policy.ceiling_ratchet;
  const active = allowed(policy, rule);
  const root = policy.contracts.find((c) =>
    c.clauses.some((a) => a.id === record?.authority),
  )?.root;
  const seed = active && project.seed ? yield* measure(project.seed, policy, root) : null;
  const base =
    active && project.revision.baseSha ? yield* measure(project.base, policy, root) : null;
  const current = yield* measure(view, policy);
  const scoped = active && root ? yield* measure(view, policy, root) : current;
  return { current, match: { root, authority: active, base, seed, scoped } };
});
