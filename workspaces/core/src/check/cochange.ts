import { posix } from "node:path";
import {
  stronglyConnected,
  packageOwner,
  type ImportEdge,
  type PackageNode,
  type FileFacts,
} from "../graph/index.ts";
import type { ChangeWindow, HistoryCommit } from "../snapshot/index.ts";

type Touch = { paths: Set<string>; weight: number };
type Node = {
  path: string;
  commits: Set<number>;
  callers: Set<string>;
  dependencies: Set<string>;
  exports: number;
  branches: number;
  exposure: number;
};

function topology(files: readonly FileFacts[]) {
  const nodes = new Map<string, Node>();
  for (const file of files) {
    if (file.role?.role !== "production") continue;
    nodes.set(file.path, {
      path: file.path,
      callers: new Set(),
      dependencies: new Set(),
      commits: new Set(),
      exports: file.symbols.filter((s) => s.exported && !s.erased).length,
      branches: file.complexity.reduce((sum, fn) => sum + fn.branches, 0),
      exposure: 0,
    });
  }
  for (const file of files) connect(nodes, file);
  return nodes;
}

function connect(nodes: Map<string, Node>, { path, imports }: FileFacts) {
  const node = nodes.get(path);
  if (!node) return;
  for (const edge of imports) {
    if (!runtime(edge)) continue;
    if (!edge.to || edge.to === path) continue;
    const target = nodes.get(edge.to);
    if (target) {
      node.dependencies.add(edge.to);
      target.callers.add(path);
    }
  }
}

function touches(history: readonly HistoryCommit[], sources: Set<string>) {
  const commits: Touch[] = [];
  const names = new Map<string, string>();
  for (const commit of history.slice(0, 100)) {
    const paths = new Set<string>();
    for (const { path, from, added, deleted } of commit.changes) {
      const current = names.get(path) ?? path;
      if (from) names.set(from, current);
      if (added === null || deleted === null || added + deleted === 0) continue;
      if (sources.has(current)) paths.add(current);
    }
    if (!paths.size) continue;
    commits.push({ paths, weight: Math.min(1, 4 / commit.changes.length) });
  }
  return commits;
}

function exclusive(a: Set<string>, b: Set<string>, path: string) {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const other of small) if (other !== path && large.has(other)) return false;
  return true;
}

function collisions(node: Node, commits: Touch[]) {
  let pairs = 0,
    weighted = 0;
  for (const i of node.commits) {
    const a = commits[i];
    if (!a) continue;
    for (const j of node.commits) {
      if (j >= i) break;
      const b = commits[j];
      if (!b || !exclusive(a.paths, b.paths, node.path)) continue;
      pairs++;
      weighted += a.weight * b.weight;
    }
  }
  return { collisionPairs: pairs, weightedPairs: weighted };
}

function adjacent(node: Node, commits: Touch[]) {
  const neighbors = node.callers.union(node.dependencies);
  for (const i of node.commits) {
    const change = commits[i];
    if (change && change.weight === 1) for (const path of change.paths) neighbors.add(path);
  }
  return neighbors;
}

function coupling(node: Node, nodes: Map<string, Node>, commits: Touch[]) {
  const neighbors = adjacent(node, commits);
  const result = [];
  for (const path of [...neighbors].sort()) {
    const other = nodes.get(path);
    if (!other || other === node || !other.commits.size) continue;
    const overlap = node.commits.intersection(other.commits);
    let support = 0;
    for (const i of overlap) support += commits[i]?.weight ?? 0;
    const total = other.commits.size;
    result.push({ path, total, shared: overlap.size, coupling: overlap.size / total, support });
  }
  return result;
}

export function cochange(window: ChangeWindow, files: readonly FileFacts[]) {
  const nodes = topology(files);
  const sources = new Set(files.filter((f) => f.role?.role !== "generated").map((f) => f.path));
  const commits = touches(window.commits, sources);
  for (const [i, { paths, weight }] of commits.entries()) {
    for (const path of paths) {
      const node = nodes.get(path);
      if (node) {
        node.commits.add(i);
        node.exposure += weight;
      }
    }
  }
  const candidates = [...nodes.values()].filter((x) => x.commits.size);
  candidates.sort((a, b) => b.exposure - a.exposure || (a.path < b.path ? -1 : 1));
  const risks = candidates.slice(0, 64).map((node) => ({
    path: node.path,
    touches: node.commits.size,
    touchRate: node.commits.size / commits.length,
    exposure: node.exposure,
    fanIn: node.callers.size,
    fanOut: node.dependencies.size,
    exports: node.exports,
    branches: node.branches,
    coupling: coupling(node, nodes, commits),
    ...collisions(node, commits),
  }));
  return {
    eligibleCommits: commits.length,
    broadCommits: commits.filter((c) => c.weight < 1).length,
    partial: window.partial,
    gaps: window.gaps,
    risks,
  };
}
export type Cochange = ReturnType<typeof cochange>;

function siblings(path: string, target: string) {
  const a = posix.dirname(path).split("/");
  const b = posix.dirname(target).split("/");
  if (a[0] === "." || b[0] === ".") return;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length || i === b.length) return;
  return { from: a.slice(0, i + 1).join("/"), to: b.slice(0, i + 1).join("/") };
}

type Links = Map<string, Set<string>>;
function shortest(members: string[], graph: Links) {
  let best: string[] = [];
  let length = Infinity;
  const allowed = new Set(members);
  for (const start of members) {
    const seen = new Set([start]);
    const queue = [{ last: start, path: [start] }];
    for (const { last, path } of queue) {
      if (path.length + 1 >= length) break;
      for (const next of graph.get(last) ?? []) {
        if (next === start) {
          best = [...path, start];
          length = best.length;
          break;
        }
        if (!allowed.has(next) || seen.has(next)) continue;
        seen.add(next);
        queue.push({ last: next, path: [...path, next] });
      }
    }
    if (best.length === 3) break;
  }
  return best;
}

function runtime(edge: ImportEdge) {
  return !edge.erased && !edge.typeOnly && edge.usage === "runtime" && !edge.issue;
}

function productionOwners(
  files: readonly FileFacts[],
  packages: readonly PackageNode[],
  builds: Set<string>,
) {
  const owners = new Map<string, PackageNode | null>();
  for (const file of files) {
    if (file.role?.role !== "production" || builds.has(file.path)) continue;
    const owner = packageOwner(packages, file.path);
    if (file.path !== posix.join(owner?.root ?? ".", "build.ts")) owners.set(file.path, owner);
  }
  return owners;
}

function runtimeGraph(
  files: readonly FileFacts[],
  packages: readonly PackageNode[],
  builds: Set<string>,
) {
  const owners = productionOwners(files, packages, builds);
  const graph: Links = new Map();
  const edges = [];
  const incoming: Links = new Map();
  for (const { path, imports } of files) {
    if (!owners.has(path)) continue;
    for (const edge of imports) {
      const { line, column, to: target } = edge;
      if (!target || !runtime(edge)) continue;
      if (!owners.has(target)) continue;
      incoming.getOrInsertComputed(target, () => new Set()).add(path);
      if (owners.get(path) !== owners.get(target)) continue;
      const pair = siblings(path, target);
      if (!pair) continue;
      graph.getOrInsertComputed(pair.from, () => new Set()).add(pair.to);
      const location = { path, line, column, endLine: line, endColumn: column };
      edges.push({ ...pair, location, target });
    }
  }
  return { graph, edges, incoming };
}

export function runtimeCycles(
  files: readonly FileFacts[],
  packages: readonly PackageNode[],
  builds: Set<string>,
  entries: Set<string>,
) {
  const { graph, edges: all, incoming } = runtimeGraph(files, packages, builds);
  const cycles = [];
  for (const members of stronglyConnected({ nodes: graph.keys(), edges: graph })) {
    if (members.length < 2) continue;
    const group = new Set(members);
    const witness = shortest(members, graph);
    const edges = all.filter((e) => group.has(e.from) && group.has(e.to));
    const links = Map.groupBy(edges, (e) => JSON.stringify([e.from, e.to]));
    const cuts = witness.slice(1).map((to, i) => links.get(JSON.stringify([witness[i], to])) ?? []);
    const cut = cuts.sort((a, b) => a.length - b.length)[0]?.[0];
    if (!cut) continue;
    const boundary = consumersOf(members, files, entries, incoming);
    cycles.push({ members, witness, edges, cut, ...boundary });
  }
  return cycles;
}

function consumersOf(
  members: string[],
  files: readonly FileFacts[],
  entries: Set<string>,
  incoming: Links,
) {
  const inside = (path: string) => members.some((dir) => path.startsWith(dir + "/"));
  const consumers = new Set<string>();
  const entryPoints = [];
  for (const { path } of files) {
    if (!inside(path)) continue;
    if (
      entries.has(path) ||
      /^(?:index\.[cm]?[jt]sx?|__init__\.py|mod\.rs)$/u.test(posix.basename(path))
    )
      entryPoints.push(path);
    for (const caller of incoming.get(path) ?? []) if (!inside(caller)) consumers.add(caller);
  }
  return { entryPoints, consumers: [...consumers].sort() };
}
