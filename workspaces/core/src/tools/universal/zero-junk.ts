import { posix } from "node:path";
import { Effect } from "effect";
import type { ModuleUsage, PackageNode } from "../../graph/index.ts";
import type { Inspection } from "../inspection.ts";
import {
  buildRoots,
  importGaps,
  workspaceIndex,
  type Workspace,
  type DependencyDemand,
} from "./workspace.ts";
import { peerDemand } from "./peers.ts";

type Module = { usage: ModuleUsage; targets: Map<string, string> };
type Modules = Map<string, Module>;
const namedOnly = Symbol("export * excludes default");
type Name = string | typeof namedOnly;
type Demand = Map<string, Set<Name>>;
const javascript = /\.[cm]?[jt]sx?$/u;

function consumption(check: Inspection, evidence?: DependencyDemand) {
  if (evidence?.gaps.size) {
    importGaps(check, evidence);
    return;
  }
  const consumed = new Set<string>();
  for (const [name, kinds] of evidence?.uses ?? [])
    if (kinds.values().some((kind) => kind !== "test")) consumed.add(name);
  return consumed;
}

function unusedDependency(check: Inspection, pkg: PackageNode, name: string) {
  check.fail(
    pkg.manifest,
    "Unused runtime dependency " + name + ".",
    "The owning package has no runtime, build, type, tooling or required peer use.",
    JSON.stringify([pkg.manifest, name]),
  );
}

const dependencies = Effect.fnUntraced(function* (check: Inspection, workspace: Workspace) {
  const peers = peerDemand(check);
  for (const pkg of workspace.packages) {
    if (pkg.ecosystem !== "node" || !pkg.manifestDependencies.length) continue;
    const consumed = consumption(check, workspace.demands.get(pkg));
    if (!consumed) continue;
    const unused = pkg.manifestDependencies.filter((name) => !consumed.has(name));
    if (!unused.length) continue;
    const required = yield* peers(pkg, consumed, unused);
    if (required)
      for (const name of unused) if (!required.has(name)) unusedDependency(check, pkg, name);
  }
});

function roots(check: Inspection, workspace: Workspace) {
  const { contracts } = check.ctx.policy;
  const external = new Set(contracts.flatMap((c) => c.entries?.external ?? []));
  const entries = new Set(contracts.flatMap((c) => c.entries?.runtime ?? []));
  for (const pkg of workspace.packages) {
    if (pkg.ecosystem !== "node") continue;
    for (const path of pkg.bin) entries.add(path);
    for (const path of pkg.entries) {
      entries.add(path);
      if (!pkg.private) external.add(path);
    }
  }
  for (const path of external) entries.add(path);
  conventional(workspace, entries);
  return { entries, external };
}
function conventional(workspace: Workspace, entries: Set<string>) {
  for (const [path, { owner, build }] of workspace.files) {
    if (build || !javascript.test(path)) continue;
    const rel = posix.relative(owner?.root ?? ".", path);
    if (/^(?:src\/)?(?:main|index)\.[cm]?[jt]sx?$/u.test(rel)) entries.add(path);
  }
}

function reachable(workspace: Workspace, entries: Set<string>) {
  const reached = new Set<string>();
  function visit(path: string | null) {
    if (path && workspace.files.get(path)?.build === false) reached.add(path);
  }
  for (const path of entries) visit(path);
  for (const path of reached) {
    for (const edge of workspace.files.get(path)?.edges ?? []) visit(edge.to);
  }
  return reached;
}

function request(demand: Demand, path: string | undefined, name: Name) {
  if (!path) return false;
  const names = demand.getOrInsertComputed(path, () => new Set());
  if (names.has(name)) return false;
  names.add(name);
  return true;
}

function destinations(workspace: Workspace, path: string, demand: Demand) {
  const targets = new Map<string, string>();
  for (const edge of workspace.files.get(path)?.edges ?? []) {
    if (!edge.to) continue;
    targets.set(edge.specifier, edge.to);
    if (edge.kind === "dynamic" || edge.kind === "require") request(demand, edge.to, "*");
  }
  return targets;
}
function consumers(demand: Demand, targets: Map<string, string>, usage: ModuleUsage) {
  for (const item of usage.imports)
    for (const name of item.names) request(demand, targets.get(item.specifier), name);
}
const modules = Effect.fnUntraced(function* (
  check: Inspection,
  workspace: Workspace,
  reached: Set<string>,
  demand: Demand,
) {
  const result: Modules = new Map();
  let count = 0;
  for (const path of reached) {
    if (++count % 16 === 0) yield* Effect.yieldNow;
    if (!javascript.test(path)) continue;
    const usage = check.resolved(yield* check.ctx.graph.moduleUsage(path));
    if (!usage) {
      check.gaps.add("Missing export facts for " + path);
      continue;
    }
    const targets = destinations(workspace, path, demand);
    consumers(demand, targets, usage);
    result.set(path, { targets, usage });
  }
  return result;
});

// Tests can consume an export, but never supply production roots or runtime dependencies.
const additionalDemand = Effect.fnUntraced(function* ({
  check,
  paths,
  files,
  demand,
}: {
  check: Inspection;
  paths: string[];
  files: Modules;
  demand: Demand;
}) {
  const { graph } = check.ctx;
  for (const [index, path] of paths.entries()) {
    if (index && index % 16 === 0) yield* Effect.yieldNow;
    if (!javascript.test(path)) continue;
    const targets = new Map<string, string>();
    for (const edge of (yield* graph.imports(path)).value) {
      if (edge.to && files.has(edge.to)) targets.set(edge.specifier, edge.to);
    }
    if (!targets.size) continue;
    const usage = check.resolved(yield* graph.moduleUsage(path));
    if (usage) consumers(demand, targets, usage);
  }
});

function forward(module: Module, name: Name) {
  const exports = module.usage.exports;
  if (name === "*") return exports;
  if (name === namedOnly) return exports.filter((e) => e.name !== "default");
  const named = exports.filter((e) => e.name === name);
  if (named.length || name === "default") return named;
  return exports.filter((e) => e.name === "*");
}

function propagate(demand: Demand, files: Modules) {
  const pending: { path: string; name: Name }[] = [...demand].flatMap(([path, names]) =>
    [...names].map((name) => ({ path, name })),
  );
  for (const { path, name } of pending) {
    const file = files.get(path);
    if (!file) continue;
    for (const entry of forward(file, name)) {
      if (!entry.specifier || !entry.imported) continue;
      const to = file.targets.get(entry.specifier);
      const requestName = name === "*" ? namedOnly : name;
      const remote = entry.name === "*" ? requestName : entry.imported;
      if (to && request(demand, to, remote)) pending.push({ path: to, name: remote });
    }
  }
}

function unusedExports(check: Inspection, files: Modules, demand: Demand) {
  propagate(demand, files);
  for (const [path, { usage }] of files) {
    const names = demand.get(path) ?? new Set<Name>();
    if (names.has("*")) continue;
    const exports = new Map(usage.exports.map((e) => [e.name, e]));
    for (const entry of exports.values()) {
      if (entry.name === "*" || names.has(entry.name)) continue;
      if (names.has(namedOnly) && entry.name !== "default") continue;
      check.fail(
        entry,
        "Unconsumed export " + entry.name + " in " + path + ".",
        "No consumer requests this export through the module graph.",
        JSON.stringify([path, "export", entry.name]),
      );
    }
  }
}

function missingRoots(check: Inspection, workspace: Workspace, reached: Set<string>) {
  const roots = new Set([...reached].map((path) => workspace.files.get(path)?.owner));
  for (const [path, file] of workspace.files) {
    if (!javascript.test(path) || file.build || roots.has(file.owner)) continue;
    check.gaps.add(
      "No production entry for " +
        (file.owner?.manifest ?? "repository") +
        ". Declare runtime or external entries.",
    );
  }
}

function unsupported(check: Inspection, workspace: Workspace) {
  for (const [path, file] of workspace.files) {
    if (file.build) continue;
    if (!javascript.test(path))
      check.limitation(
        "Unsupported zero-junk coverage outside JS/TS: " +
          (file.owner?.manifest ?? posix.extname(path)),
      );
  }
  if (check.ctx.snapshot.glob("**/*.go").length)
    check.limitation("Unsupported zero-junk coverage for Go");
}
export const zeroJunk = Effect.fnUntraced(function* (check: Inspection) {
  const workspace = yield* workspaceIndex(check);
  for (const file of workspace.files.values()) importGaps(check, file);
  if (!workspace.gaps.size) yield* dependencies(check, workspace);
  const { entries, external } = roots(check, workspace);
  const builds = yield* buildRoots({ check, workspace, entries });
  const reached = reachable(workspace, entries);
  missingRoots(check, workspace, reached);
  if (!check.gaps.size) yield* inspectSources({ check, workspace, reached, external, builds });
  unsupported(check, workspace);
});
const inspectSources = Effect.fnUntraced(function* ({
  check,
  workspace,
  reached,
  external,
  builds,
}: {
  check: Inspection;
  workspace: Workspace;
  reached: Set<string>;
  external: Set<string>;
  builds: string[];
}) {
  for (const [path, file] of workspace.files) {
    if (javascript.test(path) && !file.build && !reached.has(path))
      check.fail(
        path,
        "Unreachable production file " + path + ".",
        "No production entry reaches this file.",
        JSON.stringify([file.owner?.manifest, path]),
      );
  }
  const demand: Demand = new Map();
  for (const path of external) request(demand, path, "*");
  const files = yield* modules(check, workspace, reached, demand);
  yield* additionalDemand({ check, paths: [...workspace.tests, ...builds], files, demand });
  if (!check.gaps.size) unusedExports(check, files, demand);
});
