import { Cache, Effect } from "effect";
import { posix } from "node:path";
import * as C from "../contracts/index.ts";
import * as G from "../graph/index.ts";
import { source, staticCoverage } from "./inspection.ts";
import { invalid, toolsError } from "./errors.ts";
import { exampleFacts } from "./example-facts.ts";

const javascript = /\.[cm]?[jt]sx?$/u;

const discovery = Effect.fnUntraced(function* (view: C.View) {
  const evidence = yield* exampleFacts(view);
  const facts = yield* Cache.makeWith((file: string) => fileFacts({ view, file }), {
    capacity: view.snapshot.manifest.members.length,
  });
  const owners = (yield* view.graph.packages(".")).value;
  return { evidence, facts, owners };
});

const discoveries = new WeakMap<
  C.View["graph"],
  WeakMap<C.View["policy"], ReturnType<typeof discovery>>
>();
const shared = Effect.fnUntraced(function* (view: C.View) {
  const index = discoveries.getOrInsertComputed(view.graph, () => new WeakMap());
  const known = index.get(view.policy);
  const task = known ?? (yield* Effect.cached(discovery(view)));
  return yield* index.getOrInsert(view.policy, task);
});

// Embedded probes reuse observations only when a nomination started discovery.
export const existingEvidence = Effect.fnUntraced(function* (view: C.View) {
  const task = discoveries.get(view.graph)?.get(view.policy);
  if (!task) return;
  return (yield* task).evidence;
});

type ConfigFile = { path: string; config: G.ResolvedTsConfig };
type Pattern = ConfigFile & { field: "include" | "exclude" | "files" };
function matchesConfig({ path, config, field }: Pattern) {
  const dir = posix.dirname(config.sources[field] ?? ".");
  const file = posix.relative(dir, path);
  return config[field]?.some((pattern) => {
    const relative = posix.normalize(pattern);
    if (field === "files") return relative === file;
    const glob = /[*?]|\.[^/]+$/u.test(relative) ? relative : posix.join(relative, "**/*");
    return new Bun.Glob(glob).match(file);
  });
}

function included(file: ConfigFile) {
  if (matchesConfig({ ...file, field: "files" })) return true;
  if (matchesConfig({ ...file, field: "exclude" })) return false;
  return matchesConfig({ ...file, field: "include" }) ?? !file.config.files;
}

type PackageRequest = { view: C.View; path: string; gaps: Set<string> };
const packageTargets = Effect.fnUntraced(function* ({ view, path, gaps }: PackageRequest) {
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
    if (!included({ path, config })) gaps.add("tsc coverage is unverified for " + path);
  }
  return { packages, required };
});

type FileRequest = { view: C.View; file: string };
function recordModules({ view, file, modules }: FileRequest & { modules: Set<string> }) {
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
const fileFacts = Effect.fnUntraced(function* ({ view, file }: FileRequest) {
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

type ScopeRequest = {
  view: C.View;
  subjects: readonly C.Subject[];
  comparisonGaps: readonly string[];
};
export const exampleScope = Effect.fnUntraced(function* ({
  view,
  subjects,
  comparisonGaps,
}: ScopeRequest) {
  const [subject] = subjects;
  if (subjects.length !== 1 || subject?.role !== "example")
    return yield* invalid("Expected one nomination");
  const path = subject.target;
  const gaps = new Set(comparisonGaps);
  const checks = yield* packageTargets({ view, path, gaps });
  let unavailable = gaps.size > 0;
  const { facts, owners, evidence } = yield* shared(view);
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
    recordModules({ view, file, modules });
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
    owners,
    evidence,
  };
}, Effect.mapError(toolsError));
export type ExampleScope = Effect.Success<ReturnType<typeof exampleScope>>;
