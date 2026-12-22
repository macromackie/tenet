import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Graph, PackageNode } from "../../graph/index.ts";
import { type Contract, Topology, type TopologyNode } from "./policy-schema.ts";
import { boundaries } from "./topology-boundaries.ts";
import { projectionError } from "./projection.ts";
import { decode, Text } from "./policy-values.ts";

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

function properties(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const values: unknown[] = Object.values(value);
  return values.reduce<number>(
    (n, v) => n + properties(v),
    Array.isArray(value) ? 0 : values.length,
  );
}
const readDocument = Effect.fnUntraced(function* (graph: Graph, path: string) {
  const result = yield* graph.source(path);
  if (result.value === null) return yield* projectionError(result.gaps.join(", "), path);
  const document = yield* decode(
    Schema.fromJsonString(Schema.Record(Text, Schema.Json)),
    result.value,
  ).pipe(
    Effect.mapError((error) =>
      projectionError("Invalid package topology in " + path + ": " + error.message, path),
    ),
  );
  // JSON.parse keeps the last value for duplicate keys. Count member names before that loss.
  const keys = result.value.match(/"(?:\\.|[^"\\])*"\s*:/gu)?.length ?? 0;
  const expected = properties(document);
  if (keys !== expected)
    return yield* projectionError("Duplicate package or topology property in " + path, path);
  return document;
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

const legacy = Effect.fnUntraced(function* (
  document: unknown,
  root: string,
  path: string,
  packages: readonly PackageNode[],
) {
  const layers = yield* decode(PackageLayers, document).pipe(
    Effect.mapError((error) =>
      projectionError("Invalid package topology in " + path + ": " + error.message, path),
    ),
  );
  const nodes: TopologyNode[] = [];
  const edges = new Map<string, readonly string[]>();
  if (packages.some((pkg) => within(root, pkg))) {
    for (const [name, rule] of Object.entries(layers)) {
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
  return { nodes, edges };
});

function isManifest(document: object) {
  return Object.hasOwn(document, "packages") && !Schema.is(PackageLayers)(document);
}
export const structured = Effect.fn("tenet.contracts.structuredTopology")(function* (
  documents: readonly Document[],
  graph: Graph,
  packages: readonly PackageNode[],
) {
  const roots = new Set<string>();
  const scopes = [];
  const nodes: TopologyNode[] = [];
  const edges = new Map<string, readonly string[]>();
  for (const { root, topology } of documents) {
    if (!topology) continue;
    const path = posix.join(root, topology);
    const directory = root || ".";
    if (roots.has(directory))
      return yield* projectionError("Duplicate topology for " + directory, path);
    roots.add(directory);
    const document = yield* readDocument(graph, path);
    const manifest = isManifest(document);
    const result = manifest
      ? yield* boundaries(document, path, root, packages)
      : yield* legacy(document, root, path, packages);
    if ("scope" in result) scopes.push(result.scope);
    for (const [id, allowed] of result.edges) {
      if (edges.has(id)) return yield* projectionError("Duplicate topology node " + id, path);
      edges.set(id, allowed);
    }
    nodes.push(...result.nodes);
  }
  return yield* decode(Topology, {
    declared: true,
    kind: "packages",
    roots: [...roots],
    root: firstRoot(roots),
    nodes,
    edges: Object.fromEntries(edges),
    ...(scopes.length ? { boundaries: scopes } : {}),
  });
});
