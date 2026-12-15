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
import { boundary, Boundaries, imports } from "./boundaries.ts";

type Nodes = Map<string, TopologyNode>;
type Workspace = {
  graph: Boundaries;
  packages: readonly PackageNode[];
  nodes: Nodes;
  confined: Set<string>;
};

function covered(nodes: Nodes, pkg: PackageNode) {
  return nodes.has(pkg.manifest) || pkg.virtual || pkg.isPrivateHost;
}

function match(
  check: Inspection,
  policy: Topology,
  packages: readonly PackageNode[],
  structured: boolean,
) {
  const nodes: Nodes = new Map();
  for (const node of policy.nodes) {
    const matches = structured
      ? packages.filter((pkg) => pkg.id === node.name)
      : packageMatches(packages, node.name);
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
  check.support.packages = [...nodes.values()].map((n) => n.name);
  return nodes;
}

function dependency(pkg: PackageNode, id: string): EdgeUsage | undefined {
  if (pkg.runtimeDependencies.includes(id)) return "runtime";
  if (pkg.devDependencies.includes(id)) return "test";
  if (pkg.buildDependencies.includes(id)) return "build";
  return;
}

function connect(
  ws: Workspace,
  owner: TopologyNode,
  pkg: PackageNode,
  at: string | ImportEdge,
  usage: EdgeUsage,
  problems: string[] = [],
) {
  const node = ws.nodes.get(pkg.manifest);
  if (node) return ws.graph.connect(owner, node, at, usage, problems);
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
      const target = ws.packages.find((p) => p.ecosystem === pkg.ecosystem && p.id === name);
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
) {
  if (pkg.manifest === target.manifest) return;
  const problems: string[] = [];
  if (!publicEntry(target, edge))
    problems.push("Private import " + edge.specifier + " bypasses " + target.id + " exports");
  const declared = dependency(pkg, target.id);
  if (!declared || (edge.usage === "runtime" && declared !== "runtime"))
    problems.push("Missing " + edge.usage + " dependency " + target.id + " in " + pkg.manifest);
  connect(ws, owner, target, edge, edge.usage, problems);
}

function sourceEdge(ws: Workspace, pkg: PackageNode, owner: TopologyNode, edge: ImportEdge) {
  if (edge.external) {
    restricted(ws, owner, moduleName(edge.specifier), edge);
    return;
  }
  if (!edge.to) return;
  const target = packageOwner(ws.packages, edge.to);
  if (target) crossing(ws, owner, pkg, target, edge);
  else ws.graph.check.fail(edge, "Import outside workspace packages " + edge.to, boundary);
}

function restrictions(check: Inspection) {
  const qualifiers: string[] = [];
  for (const contract of check.ctx.policy.contracts) {
    for (const clause of contract.clauses) {
      for (const row of clause.text.split("\n")) {
        if (!row.trimStart().startsWith("|")) continue;
        for (const match of row.matchAll(/[\w@./-]+[\x60]?\s+\([^()|]+\)/gu))
          qualifiers.push(match[0].replaceAll("\x60", ""));
      }
    }
  }
  if (qualifiers.length) check.support.qualifiers = qualifiers;
}

function confinedBy(policy: Topology) {
  const names = new Set(policy.nodes.map((n) => n.name));
  return new Set(policy.nodes.flatMap((n) => n.allowed.filter((id) => !names.has(id))));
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
  if (!structured) restrictions(check);
  const ws = { graph, packages, nodes, confined };
  manifests(ws);
  for (const path of files) {
    if (!source.test(path)) continue;
    const pkg = packageOwner(packages, path);
    if (!pkg) continue;
    const owner = nodes.get(pkg.manifest);
    if (!owner) continue;
    for (const edge of yield* imports(check, path)) {
      if (yield* notice(check, edge, structured)) continue;
      sourceEdge(ws, pkg, owner, edge);
    }
  }
});

function members(check: Inspection, policy: Topology, all: readonly PackageNode[]) {
  const packages = new Set<PackageNode>();
  for (const root of policy.roots) {
    const matches = all.filter(
      (p) => p.ecosystem === "node" && (p.root === root || p.root.startsWith(under(root, ""))),
    );
    if (!matches.length)
      check.gaps.add("No package manifests for structured topology under " + root);
    for (const pkg of matches) packages.add(pkg);
  }
  return [...packages];
}
