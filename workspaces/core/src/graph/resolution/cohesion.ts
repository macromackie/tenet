import { posix } from "node:path";
import { Schema } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";
import { type FileFacts, type GraphIssue, Path } from "../syntax/file-schema.ts";
import type { FileQueries, LinkedQuery } from "./file-queries.ts";
import { lookup } from "./parse-cache.ts";
import { sources } from "../syntax/source.ts";
import { grouped } from "../syntax/errors.ts";

const Cluster = Schema.Struct({
  directory: Schema.NonEmptyString,
  family: Schema.NonEmptyString,
  members: Schema.Array(Path),
  internalEdges: Schema.Natural,
  siblingEdges: Schema.Natural,
  externalConsumers: Schema.Natural,
  unresolvedEdges: Schema.Natural,
  connectedMembers: Schema.Natural,
  siblingTargets: Schema.Natural,
});
export type CapabilityCluster = typeof Cluster.Type;

type Links = {
  targets: Set<string>;
  consumers: Set<string>;
  unresolved: number;
};

function index(files: readonly FileFacts[]) {
  const links = new Map<string, Links>();
  for (const { path, role } of files)
    if (role?.role === "production")
      links.set(path, { targets: new Set(), consumers: new Set(), unresolved: 0 });
  for (const file of files) connect(links, file);
  return links;
}

function connect(links: Map<string, Links>, { path, imports }: FileFacts) {
  const node = links.get(path);
  if (!node) return;
  for (const edge of imports) {
    if (!runtime(edge)) continue;
    if (!edge.to || edge.issue) {
      node.unresolved++;
      continue;
    }
    const target = links.get(edge.to);
    if (target && edge.to !== path) {
      node.targets.add(edge.to);
      target.consumers.add(path);
    }
  }
}
function runtime(edge: FileFacts["imports"][number]) {
  return edge.usage === "runtime" && !edge.erased && !edge.typeOnly && !edge.external;
}

function families(paths: string[]) {
  const groups = new Map<string, string[]>();
  for (const path of paths) {
    const stem = posix.parse(path).name;
    const prefix = /^([^._-]+)[._-].+/u.exec(stem)?.[1];
    if (prefix) groups.getOrInsertComputed(prefix, () => []).push(path);
  }
  return groups;
}

function measure(
  directory: string,
  family: string,
  members: string[],
  siblingTargets: number,
  links: Map<string, Links>,
): CapabilityCluster {
  const local = new Set(members);
  const connected = new Set<string>();
  const consumers = new Set<string>();
  let internalEdges = 0,
    siblingEdges = 0,
    unresolvedEdges = 0;
  for (const path of members) {
    const node = links.get(path);
    if (!node) continue;
    unresolvedEdges += node.unresolved;
    for (const caller of node.consumers) if (!local.has(caller)) consumers.add(caller);
    for (const to of node.targets) {
      if (posix.dirname(to) === directory) siblingEdges++;
      if (local.has(to)) {
        internalEdges++;
        connected.add(path).add(to);
      }
    }
  }
  return {
    directory,
    family,
    members,
    internalEdges,
    siblingEdges,
    unresolvedEdges,
    siblingTargets,
    externalConsumers: consumers.size,
    connectedMembers: connected.size,
  };
}

function clusters(files: readonly FileFacts[]) {
  const links = index(files);
  const result: CapabilityCluster[] = [];
  const directories = Map.groupBy([...links.keys()].sort(), (path) => posix.dirname(path));
  for (const [directory, paths] of directories) {
    for (const [family, members] of families(paths)) {
      if (members.length < 2) continue;
      const group = measure(directory, family, members, paths.length - 1, links);
      const baseline = (members.length - 1) / group.siblingTargets;
      if (group.connectedMembers * 2 <= members.length || group.internalEdges < 2) continue;
      if (group.internalEdges / group.siblingEdges > baseline) result.push(group);
    }
  }
  return result;
}

export function cohesion(view: Snapshot, linked: LinkedQuery<FileQueries["linked"]>) {
  return lookup(
    "cohesion",
    Schema.Array(Cluster),
    function* (root) {
      const files: FileFacts[] = [];
      const issues: GraphIssue[] = [];
      for (const path of sources(view, root)) {
        const result = yield* linked(path);
        if (result.value) files.push(result.value);
        issues.push(...result.issues);
      }
      return { value: clusters(files), ...grouped(issues) };
    },
    linked.analysis,
  );
}
