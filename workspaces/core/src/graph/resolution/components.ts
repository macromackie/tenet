import { grouped } from "../syntax/errors.ts";
import { sources, within } from "../syntax/source.ts";
import type { Resolution, FileQueries, LinkedQuery } from "./file-queries.ts";
import { type ImportEdge, GraphIssue, Path } from "../syntax/file-schema.ts";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";

type Vertex = { path: string; index: number; low: number; next: Iterator<string> };

export function componentsOf({
  graph,
  root,
  projection,
}: {
  graph: Resolution<Adjacency>;
  root: string;
  projection: "all" | "runtime" | "ordered";
}) {
  const rows = graph.value.rows.filter((row) => within({ root, file: row.path }));
  const ids = new Set(rows.flatMap((row) => row.issueIds));
  const coverage = grouped((graph.issues ?? []).filter((item) => ids.has(item.id)));
  const edges = new Map(
    rows.map((row) => [row.path, projection === "all" ? row.all : row.runtime]),
  );
  const groups = stronglyConnected({ nodes: edges.keys(), edges });
  if (projection === "ordered") return { value: dependencyOrder({ groups, edges }), ...coverage };
  if (projection === "all") return { value: groups, ...coverage };
  const value = groups.filter((group) => {
    const first = group[0];
    return group.length > 1 || (first !== undefined && edges.get(first)?.includes(first));
  });
  return { value, ...coverage };
}

export function siblingDirectories({ path, target }: { path: string; target: string }) {
  const from = path.split("/");
  const to = target.split("/");
  from.pop();
  to.pop();
  let i = 0;
  while (i < from.length && from[i] === to[i]) i++;
  if (i === from.length || i === to.length) return;
  return { from: from.slice(0, i + 1).join("/"), to: to.slice(0, i + 1).join("/") };
}

type CycleSearch = { members: ReadonlySet<string>; neighbors: (node: string) => Iterable<string> };

function cycleFrom({ start, members, neighbors }: CycleSearch & { start: string }) {
  const queue = [start];
  const previous = new Map<string, string>();
  for (const node of queue) {
    for (const to of neighbors(node)) {
      if (!members.has(to) || previous.has(to)) continue;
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
  return;
}

// Member and neighbor iteration order break ties between equally short sibling cycles.
export function shortestCycle({ members, neighbors }: CycleSearch) {
  let best: string[] = [];
  for (const start of members) {
    const path = cycleFrom({ start, members, neighbors });
    if (path && (!best.length || path.length < best.length)) best = path;
    if (best.length === 3) break;
  }
  return best;
}

export function stronglyConnected({
  nodes,
  edges,
}: {
  nodes: Iterable<string>;
  edges: ReadonlyMap<string, Iterable<string>>;
}) {
  const members = new Set(nodes);
  const value: string[][] = [];
  const seen = new Map<string, Vertex>();
  const active = new Set<string>();
  const stack: string[] = [];
  const frames: Vertex[] = [];

  function enter(path: string) {
    const targets = edges.get(path) ?? [];
    const vertex = { path, index: seen.size, low: seen.size, next: Iterator.from(targets) };
    seen.set(path, vertex);
    active.add(path);
    stack.push(path);
    frames.push(vertex);
  }

  function finish(vertex: Vertex) {
    frames.pop();
    const parent = frames.at(-1);
    if (parent) parent.low = Math.min(parent.low, vertex.low);
    if (vertex.index === vertex.low) value.push(collect({ root: vertex.path, stack, active }));
  }

  for (const path of members) {
    if (seen.has(path)) continue;
    enter(path);
    while (frames.length) {
      const vertex = frames.at(-1);
      if (!vertex) break;
      const step = vertex.next.next();
      if (step.done) {
        finish(vertex);
        continue;
      }
      if (!members.has(step.value)) continue;
      const visited = seen.get(step.value);
      if (!visited) enter(step.value);
      else if (active.has(step.value)) vertex.low = Math.min(vertex.low, visited.index);
    }
  }
  value.sort(([a = ""], [b = ""]) => (a < b ? -1 : 1));
  return value;
}

function collect({ root, stack, active }: { root: string; stack: string[]; active: Set<string> }) {
  const component: string[] = [];
  while (stack.length) {
    const member = stack.pop();
    if (member === undefined) break;
    active.delete(member);
    component.push(member);
    if (member === root) break;
  }
  return component.sort();
}

type Component = { members: string[]; rank: number; pending: number; consumers: Set<Component> };

type Components = { groups: string[][]; edges: Map<string, readonly string[]> };
function condense({ groups, edges }: Components) {
  const owners = new Map<string, Component>();
  const components = groups.map((members, rank) => {
    const group = { members, rank, pending: 0, consumers: new Set<Component>() };
    for (const member of members) owners.set(member, group);
    return group;
  });
  for (const group of components) {
    for (const member of group.members) {
      for (const target of edges.get(member) ?? []) {
        const dependency = owners.get(target);
        if (!dependency || dependency === group || dependency.consumers.has(group)) continue;
        dependency.consumers.add(group);
        group.pending++;
      }
    }
  }
  return components;
}

function dependencyOrder(input: Components) {
  const ready = new ReadyQueue();
  for (const group of condense(input)) {
    if (!group.pending) ready.push(group);
  }
  const result: string[][] = [];
  for (let group = ready.pop(); group; group = ready.pop()) {
    result.push(group.members);
    for (const caller of group.consumers) {
      caller.pending--;
      if (!caller.pending) ready.push(caller);
    }
  }
  return result;
}

// Tarjan's groups already have lexical ranks. A min-heap keeps newly ready consumers
// in competition with every other ready group, even on wide graphs.
class ReadyQueue {
  private heap: Component[] = [];

  push(group: Component) {
    let index = this.heap.length;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      const current = this.heap[parent];
      if (!current || current.rank < group.rank) break;
      this.heap[index] = current;
      index = parent;
    }
    this.heap[index] = group;
  }

  pop() {
    const first = this.heap[0];
    const last = this.heap.pop();
    if (!last || !this.heap.length) return first;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = this.heap[left + 1];
      const child = right && right.rank < (this.heap[left]?.rank ?? Infinity) ? left + 1 : left;
      const current = this.heap[child];
      if (!current || current.rank > last.rank) break;
      this.heap[index] = current;
      index = child;
    }
    this.heap[index] = last;
    return first;
  }
}

const Neighbors = Schema.Struct({
  path: Path,
  all: Schema.Array(Path),
  runtime: Schema.Array(Path),
  issueIds: Schema.Array(GraphIssue.fields.id),
});
type Neighbors = typeof Neighbors.Type;
export const Adjacency = Schema.Struct({
  rows: Schema.Array(Neighbors),
  callers: Schema.Record(Path, Schema.Array(Path)),
});
export type Adjacency = typeof Adjacency.Type;
const Network = Schema.Struct({ value: Adjacency, issues: Schema.Array(GraphIssue) });

function production(edge: ImportEdge) {
  return edge.usage === "runtime" && !(edge.reference && edge.path === edge.to);
}

type NetworkInput = { view: Snapshot; imports: LinkedQuery<FileQueries["imports"]> };
const build = Effect.fnUntraced(function* ({ view, imports }: NetworkInput) {
  const rows: Neighbors[] = [];
  const callers = new Map<string, string[]>();
  function addCaller({ target, path }: { target: string; path: string }) {
    const paths = callers.get(target);
    if (!paths) callers.set(target, [path]);
    else if (paths.at(-1) !== path) paths.push(path);
  }
  const issues: (typeof GraphIssue.Type)[] = [];
  for (const path of sources(view)) {
    const result = yield* imports(path);
    const local = result.issues ?? [];
    issues.push(...local);
    const all = new Set<string>();
    const runtime = new Set<string>();
    for (const edge of result.value) {
      for (const candidate of edge.candidates ?? []) addCaller({ target: candidate, path });
      if (!edge.to) continue;
      all.add(edge.to);
      if (production(edge)) runtime.add(edge.to);
    }
    for (const target of all) addCaller({ target, path });
    rows.push({
      path,
      issueIds: local.map((item) => item.id),
      all: [...all],
      runtime: [...runtime],
    });
  }
  return { value: { rows, callers: Object.fromEntries(callers) }, issues };
});

export const adjacency = Effect.fnUntraced(function* (input: NetworkInput) {
  const { imports } = input;
  const compute = build(input);
  const result = yield* imports.analysis?.("adjacency", ".", Network, compute) ?? compute;
  return { value: result.value, ...grouped(result.issues) };
});

type Reverse = { graph: Resolution<Adjacency>; path: string };
export function incoming({ graph: { value, ...coverage }, path }: Reverse) {
  const callers = new Set(Object.hasOwn(value.callers, path) ? value.callers[path] : []);
  return {
    value: [...callers],
    ...grouped((coverage.issues ?? []).filter((i) => i.path === path || callers.has(i.path))),
  };
}
