import { Effect } from "effect";
import type { Topology, TopologyNode } from "../../contracts/index.ts";
import type { ImportEdge, PackageNode } from "../../graph/index.ts";
import { type Inspection, source, under } from "../inspection.ts";
import { Boundaries, boundary, imports } from "./boundaries.ts";

function bootstrap(check: Inspection, root: string, edge: ImportEdge) {
  const parent = root.split("/").slice(0, -1).join("/");
  if (edge.specifier === "../package.json" && edge.to === under(parent, "package.json")) return;
  if (edge.to === under(root, "cli/index.ts")) return;
  check.fail(
    edge,
    "main.ts cannot import " + edge.specifier,
    "Startup would load dependencies outside the CLI.",
  );
}

function moduleAt(policy: Topology, roots: string[], path: string) {
  const root = roots.find((dir) => path.startsWith(under(dir, "")));
  if (!root) return;
  const relative = path.slice(under(root, "").length);
  const name = relative.split("/")[0];
  const node = policy.nodes.find((n) => n.name === name && (!n.root || n.root === root));
  return { root, relative, node };
}

function moduleImport(
  graph: Boundaries,
  policy: Topology,
  roots: string[],
  owner: TopologyNode,
  edge: ImportEdge,
) {
  const { check } = graph;
  if (edge.kind === "require")
    check.fail(
      edge,
      "Unsupported require of " + edge.specifier,
      "Only ES module loading is permitted.",
    );
  if (!edge.to) return;
  const target = moduleAt(policy, roots, edge.to);
  if (!target?.node)
    return check.fail(edge, "Import outside declared modules " + edge.to, boundary);
  if (target.node === owner) return;
  graph.connect(owner, target.node, edge);
  if (target.relative !== target.node.name + "/index.ts")
    check.fail(edge, "Private import " + edge.specifier + " resolves to " + edge.to, boundary);
}

function entries(
  check: Inspection,
  policy: Topology,
  files: Set<string>,
  locations: Map<string, Set<string>>,
) {
  const pending: string[] = [];
  for (const { name } of policy.nodes) {
    const roots = locations.get(name);
    if (!roots) pending.push(name);
    for (const root of roots ?? []) {
      const entry = under(root, name + "/index.ts");
      if (!files.has(entry)) check.fail(entry, "Missing public entry point for " + name, boundary);
    }
  }
  check.support.modules = [...locations.keys()];
  check.support.pending = pending;
  if (pending.length)
    check.gaps.add("Declared modules pending implementation: " + pending.join(", "));
}

const main = Effect.fnUntraced(function* (
  check: Inspection,
  policy: Topology,
  root: string,
  path: string,
) {
  if (!policy.nodes.some((n) => n.name === "cli" && (!n.root || n.root === root))) return;
  for (const edge of yield* imports(check, path)) bootstrap(check, root, edge);
});

const modules = Effect.fnUntraced(function* (
  graph: Boundaries,
  policy: Topology,
  files: Set<string>,
) {
  const { check } = graph;
  const roots = [...policy.roots].sort((a, b) => b.length - a.length);
  const locations = new Map<string, Set<string>>();
  const unknown = new Set<string>();
  for (const path of files) {
    const location = moduleAt(policy, roots, path);
    if (!location) continue;
    const { root, node, relative } = location;
    if (relative === "main.ts") {
      yield* main(check, policy, root, path);
      continue;
    }
    if (!node || !relative.includes("/")) {
      const name = under(root, relative.split("/")[0] ?? "");
      if (!unknown.has(name)) check.fail(path, "Unknown module " + name, boundary);
      unknown.add(name);
      continue;
    }
    locations.getOrInsertComputed(node.name, () => new Set()).add(root);
    if (!source.test(path)) continue;
    for (const edge of yield* imports(check, path)) moduleImport(graph, policy, roots, node, edge);
  }
  entries(check, policy, files, locations);
});

function packageNodes(check: Inspection, policy: Topology, packages: readonly PackageNode[]) {
  const nodes = new Map<string, TopologyNode>();
  const matched = new Set<string>();
  for (const pkg of packages) {
    const node = policy.nodes.find((n) => n.name === pkg.id || n.name === pkg.root);
    if (!node) {
      if (!pkg.isPrivateHost) check.gaps.add("No topology row for package " + pkg.id);
      continue;
    }
    if (node.root && node.root !== pkg.root) {
      check.fail(pkg.manifest, `Expected ${node.name} under ${node.root}`, boundary);
      continue;
    }
    if (matched.has(node.name)) check.gaps.add("Ambiguous workspace package " + node.name);
    matched.add(node.name);
    nodes.set(pkg.id, node);
  }
  for (const node of policy.nodes) {
    if (!matched.has(node.name)) check.gaps.add("Missing workspace package " + node.name);
  }
  check.support.packages = [...matched];
  return nodes;
}

function packageEdge(
  graph: Boundaries,
  owner: TopologyNode,
  pkg: PackageNode,
  nodes: Map<string, TopologyNode>,
  at: string | ImportEdge,
) {
  const target = nodes.get(pkg.id);
  if (target) graph.connect(owner, target, at);
  else graph.check.fail(at, "Undeclared dependency " + owner.name + " → " + pkg.id, boundary);
}

function runtimeEdges(
  graph: Boundaries,
  packages: readonly PackageNode[],
  nodes: Map<string, TopologyNode>,
) {
  const byId = new Map(packages.map((pkg) => [pkg.id, pkg]));
  for (const pkg of packages) {
    const owner = nodes.get(pkg.id);
    if (!owner) continue;
    for (const name of pkg.runtimeDependencies) {
      const target = byId.get(name);
      if (target) packageEdge(graph, owner, target, nodes, pkg.manifest);
    }
  }
}

const workspace = Effect.fnUntraced(function* (
  graph: Boundaries,
  policy: Topology,
  files: Set<string>,
  packages: readonly PackageNode[],
) {
  const { check } = graph;
  const nodes = packageNodes(check, policy, packages);
  runtimeEdges(graph, packages, nodes);
  const roots = [...packages].sort((a, b) => under(b.root, "").length - under(a.root, "").length);
  const ownerOf = (path: string) => roots.find((pkg) => path.startsWith(under(pkg.root, "")));
  for (const path of files) {
    if (!source.test(path)) continue;
    const pkg = ownerOf(path);
    if (!pkg) continue;
    const owner = nodes.get(pkg.id);
    if (!owner) continue;
    for (const edge of yield* imports(check, path)) {
      if (!edge.to) continue;
      const target = ownerOf(edge.to);
      if (target) packageEdge(graph, owner, target, nodes, edge);
      else check.fail(edge, "Import outside workspace packages " + edge.to, boundary);
    }
  }
});

function multipleModules(files: Set<string>) {
  const directories = new Set<string>();
  for (const path of files) {
    if (!source.test(path)) continue;
    const root = /^(?:.*\/)?(?:src|modules)\/[^/]+\//u.exec(path)?.[0];
    if (root) directories.add(root);
    else if (/^(?!(?:src|modules)\/)[^/]+\/index\.[cm]?[jt]sx?$/u.test(path))
      directories.add(path.slice(0, path.indexOf("/") + 1));
    if (directories.size > 1) return true;
  }
  return false;
}

export const topology = Effect.fn("tenet.packs.topology")(function* (check: Inspection) {
  const {
    read,
    snapshot,
    graph,
    policy: { topology: policy },
  } = check.ctx;
  const files = new Set(yield* read.get(snapshot.glob, "**/*"));
  const boundaries = new Boundaries(check);
  if (policy?.declared && policy.kind === "modules") yield* modules(boundaries, policy, files);
  else {
    const packages = check.resolved(yield* read.get(graph.packages, "."));
    if (!policy?.declared) {
      if (packages.length >= 2 || multipleModules(files))
        check.gaps.add("No module or package topology table declared for multi-package repository");
      return;
    }
    yield* workspace(boundaries, policy, files, packages);
  }
  boundaries.cycles();
});
