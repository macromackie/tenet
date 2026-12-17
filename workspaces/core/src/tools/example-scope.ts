import { Cache, Effect, Schema } from "effect";
import * as C from "../contracts/index.ts";
import { folderDag } from "./universal/folders.ts";
import { zeroJunk } from "./universal/zero-junk.ts";
import { posix } from "node:path";
import * as G from "../graph/index.ts";
import { Inspection, source, staticCoverage } from "./inspection.ts";
import { invalid, toolsError, validate } from "./errors.ts";
import { checks } from "./catalog.ts";

const javascript = /\.[cm]?[jt]sx?$/u;

export function missingEntry(gap: string) {
  return /^No production entry for (.+)\. Declare runtime or external entries\.$/u.exec(gap)?.[1];
}

// Missing roots stop zero-junk before it checks reachability and exports.
// A witness in the resolved subset is also a witness in the full graph.
const resolvedSources = Effect.fnUntraced(function* (check: Inspection, unresolved: Set<string>) {
  if (!check.gaps.size) return;
  const { snapshot, graph, policy } = check.ctx;
  const missing = new Set([...check.gaps].map(missingEntry).filter((m) => m !== undefined));
  if (!missing.size && !unresolved.size) return;
  const packages = (yield* graph.packages(".")).value;
  const glob = (pattern: string) =>
    snapshot.glob(pattern).filter((path) => {
      if (unresolved.has(path) || /\.(?:go|py|rs)$/u.test(path)) return false;
      return !missing.has(G.packageOwner(packages, path)?.manifest ?? "repository");
    });
  const ctx = { snapshot: { ...snapshot, glob }, graph: { ...graph }, policy };
  const proof = new Inspection(ctx, check.item, check.rule, []);
  yield* zeroJunk(proof);
  return proof;
});

const pair = Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String]));
const folderMembers = Effect.fnUntraced(function* (check: Inspection) {
  const groups = new Map<string, Set<string>>();
  for (const [failure, keys] of check.identities) {
    const folders = new Set<string>();
    for (const key of keys) {
      const [from, to] = yield* validate(pair, key);
      folders.add(from);
      folders.add(to);
    }
    groups.set(failure.anchor, folders);
  }
  return groups;
});

const repository: C.Subject = {
  id: ".",
  role: "repository",
  path: null,
  target: ".",
  symbol: null,
  ratchet: null,
  gap: null,
};

// A base gap can suppress a new failure during regression classification.
function observations(view: C.View) {
  const tasks = new Map<string, Effect.Effect<Inspection>>();
  const proofs = new Map<string, Inspection>();
  const rules = view.policy.packs.flatMap((p) => p.rules);
  const observe = Effect.fnUntraced(function* (clause: string) {
    const builtin = checks.get(clause);
    const rule = rules.find((r) => r.clause === clause);
    if (
      rule?.domain !== "repository" ||
      !builtin ||
      builtin.mode === "authority" ||
      builtin.example === false
    )
      return;
    const cached = tasks.get(clause);
    if (cached) return yield* cached;
    const check = new Inspection(view, repository, rule, []);
    const task = yield* Effect.cached(
      builtin.inspect(check).pipe(
        Effect.catch((e) => Effect.sync(() => check.reject(e.message))),
        Effect.map(() => {
          proofs.set(clause, check);
          return check;
        }),
      ),
    );
    return yield* tasks.getOrInsert(clause, task);
  });
  return { observe, proofs };
}

function origins(issues: readonly G.GraphIssue[]) {
  const unresolved = new Set<string>();
  const attributed = new Map<string, string>();
  for (const issue of issues) {
    if (issue.kind === "ownership" || issue.detail.startsWith("Global script scope")) continue;
    attributed.set(G.diagnostic(issue), issue.path);
    unresolved.add(issue.path);
  }
  return { unresolved, attributed };
}

const gapOrigins = Effect.fnUntraced(function* (
  view: C.View,
  observe: ReturnType<typeof observations>["observe"],
  attributed: Map<string, string>,
) {
  const issues = origins((yield* view.graph.runtimeComponents(".")).issues);
  for (const [gap, path] of issues.attributed) attributed.set(gap, path);
  const hazards = yield* observe("universal@2#hazard-discovery");
  for (const gap of hazards?.gaps ?? []) {
    const file = /^(.+):\d+:\d+ /u.exec(gap)?.[1];
    if (!file || !view.snapshot.file(file)) continue;
    const ops = yield* view.graph.primitiveOperations(file);
    if (ops.gaps.includes(gap) && !ops.issues.some((i) => i.kind === "ownership"))
      attributed.set(gap, file);
  }
  return issues.unresolved;
});

const discovery = Effect.fnUntraced(function* (view: C.View) {
  const { observe, proofs } = observations(view);
  const folders = new Map<string, Set<string>>();
  const attributed = new Map<string, string>();
  let resolved: Inspection | undefined;
  const originsForGaps = yield* Effect.cached(gapOrigins(view, observe, attributed));
  const resolution = yield* Effect.cached(
    Effect.gen(function* () {
      const proof = yield* observe("universal@2#zero-junk");
      if (proof) resolved = yield* resolvedSources(proof, yield* originsForGaps);
    }),
  );
  const evidence = Effect.fnUntraced(function* (clause: string, gaps: boolean) {
    const inspect = checks.get(clause)?.inspect;
    if (!inspect) return;
    if (gaps) yield* originsForGaps;
    else if (inspect !== folderDag) return;
    const proof = yield* observe(clause);
    if (!proof) return;
    if (inspect === folderDag && !folders.size)
      for (const [anchor, members] of yield* folderMembers(proof)) folders.set(anchor, members);
    if (inspect === zeroJunk) yield* resolution;
  }, Effect.mapError(toolsError));
  const local = new Map<string, Map<string, Inspection>>();
  const facts = yield* Cache.makeWith((file: string) => fileFacts(view, file), {
    capacity: view.snapshot.manifest.members.length,
  });
  const owners = (yield* view.graph.packages(".")).value;
  return {
    attributed,
    local,
    facts,
    owners,
    observe,
    proofs,
    folders,
    evidence,
    resolution: () => resolved,
  };
});

export const discoveries = new WeakMap<
  C.View["graph"],
  WeakMap<C.View["policy"], ReturnType<typeof discovery>>
>();
const shared = Effect.fnUntraced(function* (view: C.View) {
  const index = discoveries.getOrInsertComputed(view.graph, () => new WeakMap());
  const known = index.get(view.policy);
  const task = known ?? (yield* Effect.cached(discovery(view)));
  return yield* index.getOrInsert(view.policy, task);
});

function matchesConfig(
  path: string,
  config: G.ResolvedTsConfig,
  field: "include" | "exclude" | "files",
) {
  const dir = posix.dirname(config.sources[field] ?? ".");
  const file = posix.relative(dir, path);
  return config[field]?.some((pattern) => {
    const relative = posix.normalize(pattern);
    if (field === "files") return relative === file;
    const glob = /[*?]|\.[^/]+$/u.test(relative) ? relative : posix.join(relative, "**/*");
    return new Bun.Glob(glob).match(file);
  });
}

function included(path: string, config: G.ResolvedTsConfig) {
  if (matchesConfig(path, config, "files")) return true;
  if (matchesConfig(path, config, "exclude")) return false;
  return matchesConfig(path, config, "include") ?? !config.files;
}

const packageTargets = Effect.fnUntraced(function* (view: C.View, path: string, gaps: Set<string>) {
  const packages = new Map<string, string>();
  const rules = view.policy.packs.flatMap((p) => p.rules);
  const required = new Set(
    rules.filter((r) => r.domain === "file" && C.applies(r.clause, path)).map((r) => r.clause),
  );
  const files = view.snapshot.glob("**/*");
  for (const rule of rules) {
    if (rule.domain !== "package") continue;
    const targets = C.executionTargets(rule.tool ?? "tsc", files);
    const target = [...targets.values()].find((t) => t.paths.includes(path));
    if (!target) continue;
    packages.set(rule.clause, target.root);
    required.add(rule.clause);
    if (rule.tool !== "tsc" || !target.config) continue;
    const config = yield* G.resolveTsConfig(view.snapshot, posix.join(target.root, target.config));
    for (const gap of config.gaps) gaps.add(gap);
    if (!included(path, config)) gaps.add("tsc coverage is unverified for " + path);
  }
  return { packages, required };
});

function recordModules(view: C.View, file: string, modules: Set<string>) {
  const topology = view.policy.topology;
  if (topology?.kind !== "modules") return;
  for (const root of topology.roots) {
    const [name] = posix.relative(root, file).split("/");
    if (name && name !== "..") modules.add(name);
  }
}

function exampleOperations(view: C.View) {
  return view.policy.config?.hazard?.length
    ? view.graph.operations
    : view.graph.primitiveOperations;
}
const fileFacts = Effect.fnUntraced(function* (view: C.View, file: string) {
  const { graph } = view;
  const owner = yield* graph.owner(file);
  const imports = yield* graph.imports(file);
  const ops = yield* exampleOperations(view)(file);
  const gaps = [...owner.gaps, ...imports.gaps, ...ops.gaps];
  if (!ops.value) gaps.push("Missing operation facts for " + file);
  const targets: string[] = [];
  for (const edge of imports.value)
    if (edge.to && edge.usage === "runtime" && !edge.typeOnly && source.test(edge.to))
      targets.push(edge.to);
  const locations = [owner.value?.manifest ?? "repository"];
  for (let dir = posix.dirname(file); dir !== "."; dir = posix.dirname(dir)) locations.push(dir);
  return {
    owner: owner.value,
    gaps,
    targets,
    locations,
    unavailable: !staticCoverage(ops.value, [...ops.issues, ...imports.issues, ...owner.issues]),
  };
});

export const exampleScope = Effect.fnUntraced(function* (
  view: C.View,
  subjects: readonly C.Subject[],
  comparisonGaps: readonly string[],
) {
  const [subject] = subjects;
  if (subjects.length !== 1 || subject?.role !== "example")
    return yield* invalid("Expected one nomination");
  const path = subject.target;
  const gaps = new Set(comparisonGaps);
  const checks = yield* packageTargets(view, path, gaps);
  let unavailable = gaps.size > 0;
  const { facts, resolution, ...evidence } = yield* shared(view);
  const files = new Set([path]);
  const locations = new Set<string>();
  const modules = new Set<string>();
  for (const file of files) {
    const item = yield* Cache.get(facts, file);
    if (item.unavailable) unavailable = true;
    for (const gap of item.gaps) gaps.add(gap);
    for (const target of item.targets) files.add(target);
    for (const location of item.locations) locations.add(location);
    if (item.owner) modules.add(item.owner.id);
    recordModules(view, file, modules);
  }
  const javascriptOnly = [...files].every((f) => javascript.test(f));
  return {
    path,
    files,
    locations,
    modules,
    gaps,
    javascriptOnly,
    deferred: yield* view.graph.deferred({ path, files }),
    unavailable,
    ...checks,
    ...evidence,
    get resolved() {
      return resolution();
    },
  };
}, Effect.mapError(toolsError));
export type ExampleScope = Effect.Success<ReturnType<typeof exampleScope>>;
