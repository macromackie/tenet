import { posix } from "node:path";
import { fingerprint } from "../../snapshot/index.ts";
import { Effect } from "effect";
import { stronglyConnected, type ImportEdge } from "../../graph/index.ts";
import { type Inspection } from "../inspection.ts";
import { workspaceIndex, type Workspace } from "./workspace.ts";

type Edges = Map<string, Map<string, ImportEdge>>;

const folders = Effect.fnUntraced(function* (check: Inspection) {
  const workspace = yield* workspaceIndex(check);
  for (const file of workspace.files.values()) {
    if (file.build) continue;
    for (const gap of file.gaps) check.gaps.add(gap);
  }
  return workspace;
});

function connections(workspace: Workspace) {
  const edges: Edges = new Map();
  for (const { from, to, edge } of workspace.crossings) {
    if (from === to || posix.dirname(from) !== posix.dirname(to)) continue;
    if (edge.usage !== "runtime" || edge.typeOnly) continue;
    edges.getOrInsertComputed(from, () => new Map()).set(to, edge);
  }
  return edges;
}

function cycle(group: string[], edges: Edges) {
  const members = new Set(group);
  const keys: string[] = [];
  const next = new Map<string, string>();
  for (const from of group) {
    for (const to of edges.get(from)?.keys() ?? []) {
      if (!members.has(to)) continue;
      keys.push(JSON.stringify([from, to]));
      if (!next.has(from)) next.set(from, to);
    }
  }
  return witnessPath(group[0], edges, next, keys);
}
function witnessPath(
  start: string | undefined,
  edges: Edges,
  next: Map<string, string>,
  keys: string[],
) {
  const visited = new Set<string>();
  let node = start;
  while (node && !visited.has(node)) {
    visited.add(node);
    node = next.get(node);
  }
  if (!node) return;
  const path = [...visited];
  const witness = [...path.slice(path.indexOf(node)), node];
  const at = edges.get(node)?.get(witness[1] ?? "");
  return at ? { at, witness, keys: keys.sort() } : undefined;
}

export const folderDag = Effect.fnUntraced(function* (check: Inspection) {
  const edges = connections(yield* folders(check));
  const graph = new Map([...edges].map(([dir, targets]) => [dir, new Set(targets.keys())]));
  for (const group of stronglyConnected(graph.keys(), graph)) {
    if (group.length < 2) continue;
    const loop = cycle(group, edges);
    if (loop)
      check.fail(
        loop.at,
        "Runtime folder cycle " + loop.witness.join(" → "),
        "Sibling folders cannot be ordered independently.",
        { id: fingerprint(loop.keys), keys: loop.keys },
      );
  }
});

const indexFile = /^(?:index\.[cm]?[jt]sx?|__init__\.py|mod\.rs)$/u;
function declared(check: Inspection) {
  const result = new Map<string, Set<string>>();
  const { contracts, topology } = check.ctx.policy;
  for (const dir of contracts.flatMap((c) => c.entries?.capabilities ?? []))
    result.set(dir, new Set());
  if (topology?.kind === "modules" && topology.declared) {
    for (const node of topology.nodes)
      for (const root of node.root ? [node.root] : topology.roots)
        result.set(posix.join(root, node.name), new Set());
  }
  return result;
}
function boundaries(workspace: Workspace, check: Inspection) {
  const result = declared(check);
  const { contracts } = check.ctx.policy;
  for (const path of workspace.files.keys()) {
    if (indexFile.test(posix.basename(path)))
      result.getOrInsertComputed(posix.dirname(path), () => new Set()).add(path);
  }
  for (const doc of contracts)
    for (const path of doc.entries?.external ?? [])
      result.getOrInsertComputed(posix.dirname(path), () => new Set()).add(path);
  return result;
}

function boundary(from: string, target: string, entries: Map<string, Set<string>>) {
  let dir = posix.dirname(target);
  let crossed: string | undefined;
  while (dir !== "." && !from.startsWith(dir + "/")) {
    if (entries.has(dir)) crossed = dir;
    dir = posix.dirname(dir);
  }
  return crossed;
}

export const publicEntries = Effect.fnUntraced(function* (check: Inspection) {
  const workspace = yield* folders(check);
  const entries = boundaries(workspace, check);
  for (const [dir, paths] of entries)
    if (!paths.size)
      check.fail(
        dir,
        "Missing public entry for " + dir,
        "Consumers have no stable import path.",
        "missing:" + dir,
      );
  for (const { edge, from, target } of workspace.crossings) {
    const dir = boundary(edge.path, target, entries);
    if (!dir || entries.get(dir)?.has(target)) continue;
    check.fail(
      edge,
      "Private import of " + target + " bypasses " + dir + ".",
      "A caller depends on another folder's implementation.",
      JSON.stringify([from, dir, target]),
    );
  }
});
