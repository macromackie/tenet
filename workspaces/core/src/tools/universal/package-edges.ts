import { posix } from "node:path";
import { Effect } from "effect";
import {
  packageMatches,
  publicEntry,
  packageOwner,
  type PackageNode,
  type ImportEdge,
  type EdgeUsage,
} from "../../graph/index.ts";
import type { Topology, TopologyNode } from "../../contracts/index.ts";
import { type Inspection, source, under } from "../inspection.ts";
import { workspaceFor, type DependencyDemand } from "./workspace.ts";
import { boundary, Boundaries, imports } from "./boundaries.ts";

type Nodes = Map<string, TopologyNode>;
type Workspace = {
  graph: Boundaries;
  packages: readonly PackageNode[];
  nodes: Nodes;
  confined: Set<string>;
  demands: ReadonlyMap<PackageNode, DependencyDemand>;
};

function covered(nodes: Nodes, pkg: PackageNode) {
  return nodes.has(pkg.manifest) || pkg.virtual || pkg.isPrivateHost;
}

function candidates(node: TopologyNode, packages: readonly PackageNode[], structured: boolean) {
  if (node.boundary) return packages.filter((p) => p.manifest === node.boundary?.manifest);
  if (structured) return packages.filter((p) => p.ecosystem === "node" && p.id === node.name);
  return packageMatches(packages, node.name);
}
function match(
  check: Inspection,
  policy: Topology,
  packages: readonly PackageNode[],
  structured: boolean,
) {
  const nodes: Nodes = new Map();
  for (const node of policy.nodes) {
    const matches = candidates(node, packages, structured);
    const [pkg] = matches;
    if (!pkg) check.gaps.add("Missing workspace package " + node.name);
    else if (matches.length > 1) check.gaps.add("Ambiguous workspace package " + node.name);
    else if (nodes.has(pkg.manifest))
      check.fail(pkg.manifest, "Contradictory package rows for " + node.name, boundary);
    else if (node.root && node.root !== pkg.root)
      check.fail(pkg.manifest, "Expected " + node.name + " under " + node.root, boundary);
    else nodes.set(pkg.manifest, node);
  }
  for (const pkg of packages) {
    if (covered(nodes, pkg)) continue;
    check.gaps.add("No topology row for package " + pkg.id);
  }
  return nodes;
}

function dependency(pkg: PackageNode, id: string): EdgeUsage | undefined {
  if (pkg.runtimeDependencies.includes(id)) return "runtime";
  if (pkg.buildDependencies.includes(id)) return "build";
  if (pkg.devDependencies.includes(id)) return "test";
  return;
}

function connect(
  ws: Workspace,
  owner: TopologyNode,
  pkg: PackageNode,
  at: string | ImportEdge,
  usage: EdgeUsage,
  problems: string[] = [],
  testSource = false,
) {
  const node = ws.nodes.get(pkg.manifest);
  if (node) return ws.graph.connect(owner, node, at, usage, problems, testSource);
  problems.push("Undeclared dependency " + owner.name + " → " + pkg.id);
  ws.graph.check.fail(at, problems.join(". "), boundary);
}

function restricted(ws: Workspace, owner: TopologyNode, id: string, at: string | ImportEdge) {
  if (ws.confined.has(id) && !owner.allowed.includes(id))
    ws.graph.check.fail(at, "Confined dependency " + id + " in " + owner.name, boundary);
}

function manifests(ws: Workspace) {
  for (const pkg of ws.packages) {
    const owner = ws.nodes.get(pkg.manifest);
    if (!owner) continue;
    for (const name of pkg.dependencies) {
      const matches = ws.packages.filter((p) => p.ecosystem === pkg.ecosystem && p.id === name);
      if (matches.length > 1) {
        ws.graph.check.gaps.add("Ambiguous dependency " + name + " in " + pkg.manifest);
        continue;
      }
      const target = matches[0];
      const usage = dependency(pkg, name) ?? "build";
      if (target) connect(ws, owner, target, pkg.manifest, usage);
      else restricted(ws, owner, name, pkg.manifest);
    }
  }
}

function moduleName(specifier: string) {
  return specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");
}

function crossing(
  ws: Workspace,
  owner: TopologyNode,
  pkg: PackageNode,
  target: PackageNode,
  edge: ImportEdge,
  testSource: boolean,
) {
  if (pkg.manifest === target.manifest) return;
  const problems: string[] = [];
  if (!publicEntry(target, edge))
    problems.push("Private import " + edge.specifier + " bypasses " + target.id + " exports");
  const declared = dependency(pkg, target.id);
  const runtime = edge.usage === "test" && ws.demands.get(pkg)?.runtime.has(edge.id);
  const usage = runtime ? "runtime" : edge.usage;
  if (!declared || (usage === "runtime" && declared !== "runtime"))
    problems.push("Missing " + usage + " dependency " + target.id + " in " + pkg.manifest);
  connect(ws, owner, target, edge, usage, problems, testSource);
}

function sourceEdge(
  ws: Workspace,
  pkg: PackageNode,
  owner: TopologyNode,
  edge: ImportEdge,
  testSource: boolean,
) {
  if (edge.external) {
    restricted(ws, owner, moduleName(edge.specifier), edge);
    return;
  }
  if (!edge.to) return;
  const target = packageOwner(ws.packages, edge.to);
  if (target) crossing(ws, owner, pkg, target, edge, testSource);
  else ws.graph.check.fail(edge, "Import outside workspace packages " + edge.to, boundary);
}

function confinedBy(policy: Topology) {
  const names = new Set(policy.nodes.map((n) => n.name));
  return new Set(
    policy.nodes
      .filter((n) => !n.boundary)
      .flatMap((n) => n.allowed.filter((id) => !names.has(id))),
  );
}

// A bundled license notice may be imported for redistribution. Only the
// comment itself is inert. Any statement still crosses the package boundary.
const notice = Effect.fnUntraced(function* (
  check: Inspection,
  edge: ImportEdge,
  structured: boolean,
) {
  if (!structured) return false;
  if (!edge.to || !edge.sideEffectOnly || !/(?:^|\/)licenses\/[^/]+\.js$/u.test(edge.to))
    return false;
  const text = yield* check.text(edge.to);
  return (
    text !== null &&
    /^\s*\/\*![\s\S]*?\*\/\s*$/u.test(text) &&
    text.indexOf("*/") === text.lastIndexOf("*/")
  );
});

const eligible = Effect.fnUntraced(function* (
  check: Inspection,
  owner: TopologyNode,
  relative: string,
  path: string,
) {
  if (!owner.boundary?.testSources.some((p) => new Bun.Glob(p).match(relative))) return false;
  const role = yield* check.ctx.graph.role(path);
  return !role.gaps.length && role.value.role === "test";
});
export const workspace = Effect.fnUntraced(function* (
  graph: Boundaries,
  policy: Topology,
  files: Set<string>,
  all: readonly PackageNode[],
) {
  const { check } = graph;
  const structured = check.ctx.policy.contracts.some((c) => c.topology);
  const packages = structured ? members(check, policy, all) : all;
  const nodes = match(check, policy, packages, structured);
  const confined = structured ? confinedBy(policy) : new Set<string>();

  const { demands } = yield* workspaceFor(check.ctx);
  const ws = { graph, packages, nodes, confined, demands };
  manifests(ws);
  for (const path of files) {
    if (!source.test(path)) continue;
    const pkg = packageOwner(packages, path);
    if (!pkg) continue;
    const owner = nodes.get(pkg.manifest);
    if (!owner) continue;
    const relative = posix.relative(pkg.root, path);
    const testSource = yield* eligible(check, owner, relative, path);
    for (const edge of yield* imports(check, path)) {
      if (yield* notice(check, edge, structured)) continue;
      sourceEdge(ws, pkg, owner, edge, testSource);
    }
  }
});

function members(check: Inspection, policy: Topology, all: readonly PackageNode[]) {
  const packages = new Set<PackageNode>();
  for (const root of policy.roots) {
    const scope = policy.boundaries?.find((s) => s.root === root);
    const matches = all.filter(
      (p) =>
        (p.ecosystem === "node" || (scope && p.ecosystem === "cargo")) &&
        (p.root === root || p.root.startsWith(under(root, ""))),
    );
    if (!matches.length)
      check.gaps.add("No package manifests for structured topology under " + root);
    for (const pkg of matches) packages.add(pkg);
  }
  return [...packages];
}
