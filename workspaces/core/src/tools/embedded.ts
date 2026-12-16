import { Cache, Effect, Schema } from "effect";
import * as C from "../contracts/index.ts";
import { regressions, type Comparison } from "./regressions.ts";
import { namedArguments, namedOptions } from "./typescript/arguments.ts";
import { functionForm } from "./typescript/function-form.ts";
import { filenameGrammar } from "./typescript/filename.ts";
import { assertionContainment } from "./typescript/assertions.ts";
import { typedFailures } from "./typescript/failures.ts";
import { folderDag, publicEntries } from "./universal/folders.ts";
import { zeroJunk } from "./universal/zero-junk.ts";
import { hazardDiscovery } from "./universal/hazard-discovery.ts";
import { verifiableEnforcement } from "./universal/enforcement.ts";
import { canonicalExampleCoverage } from "./universal/example-coverage.ts";
import { posix } from "node:path";
import * as G from "../graph/index.ts";
import { Inspection, source, type Check } from "./inspection.ts";
import { topology } from "./universal/topology.ts";
import { components, fileCeiling, functionCeiling } from "./universal/rules.ts";
import { hazards } from "./universal/hazards.ts";
import { authority } from "./universal/authority.ts";
import { orphans } from "./universal/orphans.ts";
import { examples } from "./universal/examples.ts";
import { explicitExports, strictConfig } from "./typescript/rules.ts";
import { packageBoundaries } from "./python/rules.ts";
import { unsafeContainment } from "./rust/rules.ts";
import { invalid, toolsError, validate } from "./errors.ts";
const checks = new Map<string, Check>([
  ["universal@1#module-dag", topology],
  ["universal@1#acyclic-components", components],
  ["universal@1#file-ceiling", fileCeiling],
  ["universal@1#function-ceiling", functionCeiling],
  ["universal@1#hazard-containment", hazards],
  [C.exampleRule, examples],
  ["universal@1#no-orphan-helpers", orphans],
  ["universal@1#policy-authority", authority],
  ["typescript@1#explicit-exports", explicitExports],
  ["typescript@1#strict-tsconfig", strictConfig],
  ["typescript@2#named-arguments", namedArguments],
  ["typescript@2#named-options", namedOptions],
  ["typescript@2#function-form", functionForm],
  ["typescript@2#filename-grammar", filenameGrammar],
  ["typescript@2#assertion-containment", assertionContainment],
  ["typescript@2#typed-failures", typedFailures],
  ["universal@2#folder-dag", folderDag],
  ["universal@2#public-entries", publicEntries],
  ["universal@2#zero-junk", zeroJunk],
  ["universal@2#hazard-discovery", hazardDiscovery],
  ["universal@2#verifiable-enforcement", verifiableEnforcement],
  ["universal@2#canonical-example-coverage", canonicalExampleCoverage],
  ["python@1#package-boundaries", packageBoundaries],
  ["rust@1#unsafe-containment", unsafeContainment],
]);

export const embedded = Effect.fn("tenet.tools.embedded")(function* ({
  view,
  rule,
  subjects,
  changes,
  problem,
  prior,
}: {
  view: C.View;
  rule: C.Rule;
  subjects: readonly C.Subject[];
  changes: readonly C.PolicyChange[];
  problem: string | null;
  prior: Comparison | null;
}) {
  const run = checks.get(rule.clause);
  if (!run) return yield* invalid("No embedded check " + rule.clause);
  const task = discoveries.get(view.graph)?.get(view.policy);
  const evidence = task ? yield* task : undefined;
  const proof = evidence?.proofs.get(rule.clause);
  const batch = ["file", "symbol", "package"].includes(rule.domain);
  const inspected = new Map<string, Inspection>();
  const inspect: Check = (check) => {
    if (check.ctx !== view) return run(check);
    if (proof) return replay(check, proof);
    if (evidence && batch && !problem) inspected.set(check.item.id, check);
    return run(check);
  };
  const result = yield* regressions({ view, subjects, rule, inspect, changes }, prior);
  if (result.gaps.length && inspected.size) evidence?.local.set(rule.clause, inspected);
  const gaps = problem ? [...new Set([...result.gaps, problem])] : result.gaps;
  return { ...result, gaps, exit: null, stdout: null, stderr: null };
}, Effect.mapError(toolsError));

const javascript = /\.[cm]?[jt]sx?$/u;

export function missingEntry(gap: string) {
  return /^No production entry for (.+)\. Declare runtime or external entries\.$/u.exec(gap)?.[1];
}

// Missing roots stop zero-junk before it checks reachability and exports.
// A witness in the resolved subset is also a witness in the full graph.
const resolvedSources = Effect.fnUntraced(function* (check: Inspection, unresolved: Set<string>) {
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
const observations = Effect.fnUntraced(function* (view: C.View, unresolved: Set<string>) {
  const proofs = new Map<string, Inspection>();
  let folders = new Map<string, Set<string>>();
  let resolved: Inspection | undefined;
  for (const rule of view.policy.packs.flatMap((p) => p.rules)) {
    if (rule.domain !== "repository" || !rule.clause.startsWith("universal@2#")) continue;
    const inspect = checks.get(rule.clause);
    if (!inspect) continue;
    const check = new Inspection(view, repository, rule, []);
    yield* inspect(check).pipe(Effect.catch((e) => Effect.sync(() => check.gaps.add(e.message))));
    if (inspect === folderDag) folders = yield* folderMembers(check);
    if (inspect === zeroJunk && check.gaps.size)
      resolved = yield* resolvedSources(check, unresolved);
    proofs.set(rule.clause, check);
  }
  return { proofs, folders, resolved };
});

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

const discovery = Effect.fnUntraced(function* (view: C.View) {
  const { unresolved, attributed } = origins((yield* view.graph.runtimeComponents(".")).issues);
  const evidence = yield* observations(view, unresolved);
  const hazards = evidence.proofs.get("universal@2#hazard-discovery");
  for (const gap of hazards?.gaps ?? []) {
    const file = /^(.+):\d+:\d+ /u.exec(gap)?.[1];
    if (!file || !view.snapshot.file(file)) continue;
    const ops = yield* view.graph.operations(file);
    if (ops.gaps.includes(gap) && !ops.issues.some((i) => i.kind === "ownership"))
      attributed.set(gap, file);
  }
  const local = new Map<string, Map<string, Inspection>>();
  const facts = yield* Cache.makeWith((file: string) => fileFacts(view, file), {
    capacity: view.snapshot.manifest.members.length,
  });
  const owners = (yield* view.graph.packages(".")).value;
  return { attributed, local, facts, owners, ...evidence };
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

function replay(check: Inspection, proof: Inspection) {
  for (const gap of proof.gaps) check.gaps.add(gap);
  for (const [diagnostic, keys] of proof.identities) check.identities.set(diagnostic, keys);
  for (const failure of proof.failures) check.failures.push(failure);
  return Effect.void;
}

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

const fileFacts = Effect.fnUntraced(function* (view: C.View, file: string) {
  const { graph } = view;
  const owner = yield* graph.owner(file);
  const imports = yield* graph.imports(file);
  const ops = yield* graph.operations(file);
  const gaps = [...owner.gaps, ...imports.gaps, ...ops.gaps];
  if (!ops.value) gaps.push("Missing operation facts for " + file);
  const targets: string[] = [];
  for (const edge of imports.value)
    if (edge.to && edge.usage === "runtime" && !edge.typeOnly && source.test(edge.to))
      targets.push(edge.to);
  const locations = [owner.value?.manifest ?? "repository"];
  for (let dir = posix.dirname(file); dir !== "."; dir = posix.dirname(dir)) locations.push(dir);
  return { owner: owner.value, gaps, targets, locations };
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
  const { facts, ...evidence } = yield* shared(view);
  const files = new Set([path]);
  const locations = new Set<string>();
  const modules = new Set<string>();
  for (const file of files) {
    const item = yield* Cache.get(facts, file);
    for (const gap of item.gaps) gaps.add(gap);
    for (const target of item.targets) files.add(target);
    for (const location of item.locations) locations.add(location);
    if (item.owner) modules.add(item.owner.id);
    recordModules(view, file, modules);
  }
  const javascriptOnly = [...files].every((f) => javascript.test(f));
  return { path, files, locations, modules, gaps, javascriptOnly, ...checks, ...evidence };
}, Effect.mapError(toolsError));
export type ExampleScope = Effect.Success<ReturnType<typeof exampleScope>>;
