import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Graph, PackageNode } from "../graph/index.ts";
import type { Reader } from "../kernel/index.ts";
import { type Contract, Topology, type TopologyNode } from "./policy.ts";
import { projectionError } from "./projection.ts";
import { decode, Text } from "./validate.ts";

const Names = Schema.Array(Text).check(Schema.isUnique());
const Layer = Schema.Struct({
  layer: Schema.Natural,
  lane: Schema.Literals(["node", "worker", "shared", "browser"]),
  consumers: Schema.optionalKey(Names),
  confines: Schema.optionalKey(Names),
  owns: Schema.optionalKey(Text),
  dialect: Schema.optionalKey(Text),
  kind: Schema.optionalKey(Text),
  criterion: Schema.optionalKey(Text),
});
const PackageLayers = Schema.Record(Text, Layer);
type Layers = typeof PackageLayers.Type;
type Document = Pick<Contract, "root" | "topology">;

const readLayers = Effect.fnUntraced(function* (read: Reader, graph: Graph, path: string) {
  const result = yield* read.get(graph.source, path);
  if (result.value === null) return yield* projectionError(result.gaps.join(", "), path);
  const layers = yield* decode(Schema.fromJsonString(PackageLayers), result.value).pipe(
    Effect.mapError((error) =>
      projectionError("Invalid package topology in " + path + ": " + error.message, path),
    ),
  );
  // JSON.parse keeps the last value for duplicate keys. Count member names before that loss.
  const keys = result.value.match(/"(?:\\.|[^"\\])*"\s*:/gu)?.length ?? 0;
  const expected = Object.values(layers).reduce((n, item) => n + 1 + Object.keys(item).length, 0);
  if (keys !== expected)
    return yield* projectionError("Duplicate package or topology property in " + path, path);
  return layers;
});

function project(
  name: string,
  layers: Layers,
  pkg: PackageNode | undefined,
  rule: typeof Layer.Type,
) {
  const internal = (id: string) => Object.hasOwn(layers, id);
  const runtime = pkg?.runtimeDependencies.filter(internal) ?? [];
  const allowed = [...(pkg?.dependencies.filter(internal) ?? []), ...(rule.confines ?? [])];
  const node: TopologyNode = {
    name,
    allowed,
    layer: String(rule.layer),
    lane: rule.lane,
    ...(pkg ? { root: pkg.root } : {}),
    ...(rule.consumers ? { allowedConsumers: rule.consumers } : {}),
  };
  return { node, runtime };
}

function within(root: string, pkg: PackageNode) {
  return (
    pkg.ecosystem === "node" && (!root || pkg.root === root || pkg.root.startsWith(root + "/"))
  );
}

function firstRoot(roots: Set<string>) {
  return roots.values().next().value ?? ".";
}

function confinesInternal(rule: typeof Layer.Type, layers: Layers) {
  return rule.confines?.some((id) => Object.hasOwn(layers, id));
}

export const structured = Effect.fn("tenet.contracts.structuredTopology")(function* (
  documents: readonly Document[],
  read: Reader,
  graph: Graph,
  packages: readonly PackageNode[],
) {
  const roots = new Set<string>();
  const nodes: TopologyNode[] = [];
  const edges = new Map<string, readonly string[]>();
  for (const { root, topology } of documents) {
    if (!topology) continue;
    const path = posix.join(root, topology);
    const directory = root || ".";
    if (roots.has(directory))
      return yield* projectionError("Duplicate topology for " + directory, path);
    roots.add(directory);
    // Migration can bind the source before a workspace exists. No package claim is possible yet.
    if (!packages.some((pkg) => within(root, pkg))) continue;
    const layers = yield* readLayers(read, graph, path);
    for (const [name, rule] of Object.entries(layers)) {
      if (edges.has(name)) return yield* projectionError("Duplicate topology node " + name, path);
      const matches = packages.filter((pkg) => within(root, pkg) && pkg.id === name);
      if (matches.length > 1)
        return yield* projectionError("Ambiguous workspace package " + name, path);
      if (confinesInternal(rule, layers))
        return yield* projectionError("Confined dependency must be third-party in " + name, path);
      const { node, runtime } = project(name, layers, matches[0], rule);
      nodes.push(node);
      edges.set(name, runtime);
    }
  }
  return yield* decode(Topology, {
    declared: true,
    kind: "packages",
    roots: [...roots],
    root: firstRoot(roots),
    nodes,
    edges: Object.fromEntries(edges),
  });
});
