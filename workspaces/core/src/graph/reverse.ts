import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import type { Graph, Resolution, ImportEdge } from "./model.ts";
import { grouped } from "./issues.ts";
import { GraphIssue, Path } from "./decode.ts";
import { sources } from "./source.ts";
import type { LinkedQuery } from "./cache.ts";

const Neighbors = Schema.Struct({
  path: Path,
  all: Schema.Array(Path),
  runtime: Schema.Array(Path),
  development: Schema.Array(Path),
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

const build = Effect.fnUntraced(function* (view: Snapshot, imports: Graph["imports"]) {
  const rows: Neighbors[] = [];
  const callers = new Map<string, string[]>();
  const issues: (typeof GraphIssue.Type)[] = [];
  for (const path of sources(view)) {
    const result = yield* imports(path);
    const local = result.issues ?? [];
    issues.push(...local);
    const all = new Set<string>();
    const runtime = new Set<string>();
    const development = new Set<string>();
    for (const edge of result.value) {
      if (!edge.to) continue;
      all.add(edge.to);
      if (edge.usage === "test" || edge.usage === "build") development.add(edge.to);
      if (production(edge)) runtime.add(edge.to);
    }
    for (const target of all) callers.getOrInsertComputed(target, () => []).push(path);
    rows.push({
      path,
      development: [...development],
      issueIds: local.map((item) => item.id),
      all: [...all],
      runtime: [...runtime],
    });
  }
  return { value: { rows, callers: Object.fromEntries(callers) }, issues };
});

export const adjacency = Effect.fnUntraced(function* (
  view: Snapshot,
  imports: LinkedQuery<Graph["imports"]>,
) {
  const compute = build(view, imports);
  const result = yield* imports.analysis?.("adjacency", ".", Network, compute) ?? compute;
  return { value: result.value, ...grouped(result.issues) };
});

export function incoming({ value, ...coverage }: Resolution<Adjacency>, path: string) {
  const callers = Object.hasOwn(value.callers, path) ? (value.callers[path] ?? []) : [];
  return {
    value: callers,
    ...grouped((coverage.issues ?? []).filter((i) => i.path === path || callers.includes(i.path))),
  };
}
