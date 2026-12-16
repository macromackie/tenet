import { posix } from "node:path";
import { fingerprint } from "../../snapshot/index.ts";
import { Effect } from "effect";
import { stronglyConnected, type ImportEdge } from "../../graph/index.ts";
import { type Inspection } from "../inspection.ts";
import type { View } from "../../contracts/index.ts";
import { workspaceFor, workspaceIndex, type Workspace } from "./workspace.ts";

export type RuntimeFolderEdge = { from: string; to: string; target: string; edge: ImportEdge };
export type RuntimeFolderComponent = {
  readonly members: readonly string[];
  readonly witness: readonly string[];
  readonly edges: readonly RuntimeFolderEdge[];
};
type Edges = Map<string, Map<string, RuntimeFolderEdge[]>>;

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
  for (const crossing of workspace.crossings) {
    const { from, to, edge } = crossing;
    if (from === to || posix.dirname(from) !== posix.dirname(to)) continue;
    if (edge.usage !== "runtime" || edge.typeOnly || edge.erased) continue;
    const targets = edges.getOrInsertComputed(from, () => new Map());
    targets.getOrInsertComputed(to, () => []).push(crossing);
  }
  return edges;
}

function shortest(start: string, group: Set<string>, edges: Edges) {
  const queue = [start];
  const previous = new Map<string, string>();
  for (const node of queue) {
    for (const to of [...(edges.get(node)?.keys() ?? [])].sort()) {
      if (!group.has(to) || previous.has(to)) continue;
      if (to === start) {
        const path = [start, node];
        for (let parent = previous.get(node); parent; parent = previous.get(parent))
          path.push(parent);
        return path.reverse();
      }
      previous.set(to, node);
      queue.push(to);
    }
  }
  return [];
}

function component(members: string[], graph: Edges): RuntimeFolderComponent {
  const group = new Set(members);
  const edges: RuntimeFolderEdge[] = [];
  let witness: string[] = [];
  for (const member of members) {
    for (const [to, links] of graph.get(member) ?? []) if (group.has(to)) edges.push(...links);
    if (witness.length === 3) continue;
    const path = shortest(member, group, graph);
    if (!witness.length || path.length < witness.length) witness = path;
  }
  return { members, witness, edges };
}

export const runtimeFolderComponents = Effect.fn("tenet.tools.runtimeFolderComponents")(function* (
  view: View,
) {
  const workspace = yield* workspaceFor(view);
  const gaps = new Set(workspace.gaps);
  for (const file of workspace.files.values()) {
    if (!file.build) for (const gap of file.gaps) gaps.add(gap);
  }
  const edges = connections(workspace);
  const graph = new Map([...edges].map(([dir, targets]) => [dir, targets.keys()]));
  const components = stronglyConnected(graph.keys(), graph)
    .filter((group) => group.length > 1)
    .map((group) => component(group, edges));
  return { components, gaps: [...gaps] };
});

export const folderDag = Effect.fnUntraced(function* (check: Inspection) {
  const { components, gaps } = yield* runtimeFolderComponents(check.ctx);
  for (const gap of gaps) check.gaps.add(gap);
  for (const { witness, edges } of components) {
    const at = edges.find((e) => e.from === witness[0] && e.to === witness[1]);
    const keys = [...new Set(edges.map(({ from, to }) => JSON.stringify([from, to])))].sort();
    if (at)
      check.fail(
        at.edge,
        "Runtime folder cycle " + witness.join(" → "),
        "Sibling folders cannot be ordered independently.",
        { id: fingerprint(keys), keys },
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
