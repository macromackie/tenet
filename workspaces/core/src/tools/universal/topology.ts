import { Effect } from "effect";
import type { Topology, TopologyNode } from "../../contracts/index.ts";
import { workspace } from "./package-edges.ts";
import type { ImportEdge } from "../../graph/index.ts";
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
  const problems: string[] = [];
  if (target.relative !== target.node.name + "/index.ts")
    problems.push("Private import " + edge.specifier + " resolves to " + edge.to);
  graph.connect(owner, target.node, edge, edge.usage, problems);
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

function included(policy: Topology, files: Set<string>) {
  const exclusions =
    policy.boundaries?.flatMap((scope) =>
      scope.exclusions.map((e) => new Bun.Glob(under(scope.root, e.pattern))),
    ) ?? [];
  const keep = (path: string) => !exclusions.some((glob) => glob.match(path));
  if (exclusions.length) for (const file of files) if (!keep(file)) files.delete(file);
  return keep;
}
export const topology = Effect.fn("tenet.tools.topology")(function* (check: Inspection) {
  const {
    snapshot,
    graph,
    policy: { topology: policy },
  } = check.ctx;
  const files = new Set(snapshot.projectedGlob("**/*"));
  const boundaries = new Boundaries(check);
  const discovery = yield* graph.packages(".");

  if (policy?.declared && policy.kind === "modules") yield* modules(boundaries, policy, files);
  else {
    const packages = check.resolved(discovery);
    if (!policy?.declared) {
      if (packages.length >= 2 || multipleModules(files))
        check.gaps.add("No module or package topology table declared for multi-package repository");
      return;
    }
    const keep = included(policy, files);
    yield* workspace(
      boundaries,
      policy,
      files,
      packages.filter((pkg) => keep(pkg.manifest)),
    );
  }
  boundaries.cycles();
});
