import type { Diagnostic } from "../receipt.ts";
import { Effect, Option, Schema } from "effect";
import { posix } from "node:path";
import {
  automation,
  explicitRoles,
  pathsFor,
  type View,
  type Policy,
} from "../../contracts/index.ts";
import {
  type Execution,
  task,
  resolveCommand,
  siblingDirectories,
  roleAssignment,
  packageOwner,
  type Graph,
  type ImportEdge,
  type PackageNode,
} from "../../graph/index.ts";
import { type Inspection, source, staticCoverage } from "../inspection.ts";

type File = {
  owner: PackageNode | null;
  edges: readonly ImportEdge[];
  build: boolean;
  gaps: readonly string[];
  deterministic: boolean;
};
type Crossing = { edge: ImportEdge; from: string; to: string; target: string };

function crossings(files: Map<string, File>) {
  const result: Crossing[] = [];
  for (const [path, file] of files) {
    if (file.build) continue;
    for (const edge of file.edges) {
      if (!edge.to) continue;
      const dest = files.get(edge.to);
      if (!dest || dest.build || dest.owner !== file.owner) continue;
      const dirs = siblingDirectories(edge.path, edge.to) ?? {
        from: posix.dirname(path),
        to: posix.dirname(edge.to),
      };
      result.push({ edge, ...dirs, target: edge.to });
    }
  }
  return result;
}
type Use = "runtime" | "type" | "build" | "test" | "tooling";
type Candidate = File & { role: string; explicit: boolean };
export type DependencyDemand = {
  uses: Map<string, Set<Use>>;
  runtime: Set<string>;
  gaps: Set<string>;
  deterministic: boolean;
};

function packageRole(path: string, file: Candidate) {
  if (file.build) return "build";
  if (file.role === "test" && !file.explicit && file.owner)
    return roleAssignment(posix.relative(file.owner.root, path)).role;
  return file.role;
}

function executable(path: string, file: Candidate) {
  const role = packageRole(path, file);
  if (role === "production" || role === "build") return true;
  if (!file.owner || file.explicit) return false;
  return file.owner.entries.includes(path) || file.owner.bin.includes(path);
}

function executablePaths(files: Map<string, Candidate>, policy: Policy) {
  const reached = new Set(
    policy.contracts.flatMap((c) => [
      ...(c.entries?.runtime ?? []),
      ...(c.entries?.external ?? []),
    ]),
  );
  for (const [path, file] of files) if (executable(path, file)) reached.add(path);
  for (const path of reached) {
    const file = files.get(path);
    if (!file) continue;
    for (const { to } of file.edges) {
      if (!to) continue;
      const dest = files.get(to);
      if (dest && !dest.explicit && file.owner === dest.owner) reached.add(to);
    }
  }
  return reached;
}

function recordGaps(evidence: DependencyDemand, file: Candidate) {
  for (const gap of file.gaps) evidence.gaps.add(gap);
  if (file.gaps.length && !file.deterministic) evidence.deterministic = false;
}

function record(evidence: DependencyDemand, file: Candidate, usage: Use) {
  if (usage !== "test") recordGaps(evidence, file);
  for (const { id, specifier, erased, typeOnly } of file.edges) {
    const name = specifier
      .split("/")
      .slice(0, specifier.startsWith("@") ? 2 : 1)
      .join("/");
    const kinds = evidence.uses.getOrInsertComputed(name, () => new Set());
    const kind = usage !== "test" && (erased || typeOnly) ? "type" : usage;
    kinds.add(kind);
    if (kind === "runtime") evidence.runtime.add(id);
  }
}

function demand(files: Map<string, Candidate>, policy: Policy) {
  const reached = executablePaths(files, policy);
  const owners = new Map<PackageNode, DependencyDemand>();
  for (const [path, file] of files) {
    const owner = file.owner;
    if (!owner || owner.ecosystem !== "node") continue;
    const evidence = owners.getOrInsertComputed(owner, () => ({
      uses: new Map(),
      runtime: new Set<string>(),
      gaps: new Set<string>(),
      deterministic: true,
    }));
    if (file.build) record(evidence, file, "build");
    else if (reached.has(path)) record(evidence, file, "runtime");
    else if (packageRole(path, file) === "test") record(evidence, file, "test");
    else record(evidence, file, "tooling");
  }
  return owners;
}

function include(role: string, build: boolean, owner: PackageNode | null) {
  if (build || role === "production") return true;
  return role !== "generated" && owner?.ecosystem === "node";
}
function production(candidates: Map<string, Candidate>) {
  const files = new Map<string, File>();
  for (const [path, file] of candidates)
    if (file.role === "production" || file.build) files.set(path, file);
  return files;
}

const index = Effect.fnUntraced(function* (view: View) {
  const { graph, snapshot, policy } = view;
  const packages = yield* graph.packages(".");
  const gaps = new Set(packages.gaps);
  const builds = new Set(policy.contracts.flatMap((c) => c.entries?.build ?? []));
  const candidates = new Map<string, Candidate>();
  const override = explicitRoles(policy.config?.roles);
  const tests: string[] = [];
  const tools: string[] = [];
  const consumers = new Map([
    ["test", tests],
    ["tooling", tools],
  ]);
  const sources = snapshot.glob("**/*").filter((p) => source.test(p));
  const subjects = yield* pathsFor(view, policy, sources);
  for (const { role, target: path, gap } of subjects) {
    if (gap) gaps.add(gap);
    consumers.get(role)?.push(path);
    const owner = packageOwner(packages.value, path);
    const build = builds.has(path) || path === posix.join(owner?.root ?? ".", "build.ts");
    if (!include(role, build, owner)) continue;
    const result = yield* graph.imports(path);
    candidates.set(path, {
      owner,
      role,
      explicit: !!override(path).length,
      edges: result.value,
      build,
      gaps: result.gaps,
      deterministic: result.issues.length > 0 && staticCoverage(result.value, result.issues),
    });
  }
  const demands = demand(candidates, policy);
  const files = production(candidates);
  return {
    files,
    tests,
    tools,
    demands,
    packages: packages.value,
    gaps,
    crossings: crossings(files),
  };
});

const indexes = new WeakMap<Graph, WeakMap<Policy, ReturnType<typeof index>>>();
export const workspaceFor = Effect.fnUntraced(function* (view: View) {
  const { graph, policy } = view;
  const byPolicy = indexes.getOrInsertComputed(
    graph,
    () => new WeakMap<Policy, ReturnType<typeof index>>(),
  );
  const known = byPolicy.get(policy);
  const task = known ?? (yield* Effect.cached(index(view)));
  if (!known) byPolicy.set(policy, task);
  return yield* task;
});
export const workspaceIndex = Effect.fnUntraced(function* (check: Inspection) {
  const result = yield* workspaceFor(check.ctx);
  for (const gap of result.gaps) check.gaps.add(gap);
  return result;
});
export function importGaps(
  check: Inspection,
  file: Pick<File, "deterministic"> & { gaps: Iterable<string> },
) {
  for (const gap of file.gaps) {
    if (file.deterministic) check.limitation(gap);
    else check.gaps.add(gap);
  }
}

export type Workspace = Effect.Success<ReturnType<typeof workspaceIndex>>;

function launched({ graph, root, path }: { graph: Execution; root: string; path: string }) {
  const commands = graph.commands.get(task(root, "package", "build")) ?? [];
  return commands.some((command) => !command.suppressed && resolveCommand(graph, command) === path);
}

// A package build can be the only production consumer of a static site.
export const buildRoots = Effect.fnUntraced(function* ({
  check,
  workspace,
  entries,
}: {
  check: Inspection;
  workspace: Workspace;
  entries: Set<string>;
}) {
  const { graph, live } = yield* automation(check.ctx);
  const builds = workspace.tools.filter((path) => live.reached.has(path));
  for (const [path, file] of workspace.files) {
    if (!file.build || file.owner?.ecosystem !== "node") continue;
    if (!launched({ graph, root: file.owner.root, path })) continue;
    builds.push(path);
    for (const edge of file.edges) if (edge.to) entries.add(edge.to);
    const facts = check.resolved(yield* check.ctx.graph.automationFacts(path));
    if (facts) for (const target of facts.bundled) entries.add(target);
  }
  return builds;
});

type Baseline = { view: View; gaps: readonly string[]; rule: string };
export const incompletePaths = Effect.fnUntraced(function* ({ view, gaps, rule }: Baseline) {
  const hazards = rule === "universal@2#hazard-discovery";
  if (!hazards && !["universal@2#folder-dag", "universal@2#public-entries"].includes(rule)) return;
  const paths = new Set<string>();
  for (const gap of gaps) {
    const path = yield* origin(view, gap, hazards);
    if (!path) return;
    paths.add(path);
  }
  if (hazards) includeCallers(paths, yield* workspaceFor(view));
  return paths;
});

const origin = Effect.fnUntraced(function* (view: View, gap: string, hazards: boolean) {
  const path = /^(.+?):\d+:\d+ /u.exec(gap)?.[1];
  if (!path || !view.snapshot.file(path)) return;
  const facts = hazards
    ? yield* view.graph.primitiveOperations(path)
    : yield* view.graph.imports(path);
  if (!facts.gaps.includes(gap) || facts.issues.some((i) => i.kind === "ownership")) return;
  return path;
});

function includeCallers(paths: Set<string>, workspace: Workspace) {
  const callers = new Map<string, string[]>();
  for (const [path, file] of workspace.files)
    for (const { to, typeOnly, erased } of file.edges)
      if (to && !typeOnly && !erased) callers.getOrInsertComputed(to, () => []).push(path);
  for (const file of paths) for (const caller of callers.get(file) ?? []) paths.add(caller);
}

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)));
export function affected(d: Diagnostic, keys: readonly string[] | undefined, paths: Set<string>) {
  if (!d.location || paths.has(d.location.path)) return true;
  if (d.code === "universal@2#hazard-discovery") return false;
  if (d.code === "universal@2#public-entries") {
    if (d.anchor.startsWith("missing:"))
      return paths.values().some((path) => path.startsWith(d.location?.path + "/"));
    const edge = Option.getOrUndefined(decode(d.anchor));
    return !edge?.[2] || paths.has(edge[2]);
  }

  return componentGap(keys, paths);
}
function componentGap(keys: readonly string[] | undefined, paths: Set<string>) {
  if (!keys?.length) return true;
  for (const key of keys) {
    const pair = Option.getOrUndefined(decode(key));
    if (!pair || pair.some((dir) => paths.values().some((path) => path.startsWith(dir + "/"))))
      return true;
  }
  return false;
}
