import { Effect, Schema } from "effect";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import type { Graph, Resolution, ImportEdge } from "./index.ts";
import { grouped } from "./issues.ts";
import { GraphIssue, Path } from "./decode.ts";
import { sources } from "./source.ts";

const Neighbors = Schema.Struct({
  path: Path,
  all: Schema.Array(Path),
  runtime: Schema.Array(Path),
  development: Schema.Array(Path),
  issueIds: Schema.Array(GraphIssue.fields.id),
});
type Neighbors = typeof Neighbors.Type;
export const Adjacency = Schema.Array(Neighbors);
export type Adjacency = typeof Adjacency.Type;

function production(edge: ImportEdge) {
  return edge.usage === "runtime" && !(edge.path.endsWith(".rs") && edge.to === edge.path);
}

export const adjacency = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  imports: Graph["imports"],
) {
  const value: Neighbors[] = [];
  const issues: (typeof GraphIssue.Type)[] = [];
  for (const path of yield* sources(view, read)) {
    const result = yield* read.get(imports, path);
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
    value.push({
      path,
      development: [...development],
      issueIds: local.map((item) => item.id),
      all: [...all],
      runtime: [...runtime],
    });
  }
  return { value, ...grouped(issues) };
});

const indexes = new WeakMap<Adjacency, Map<string, string[]>>();

export function incoming({ value, ...coverage }: Resolution<Adjacency>, path: string) {
  const index = indexes.getOrInsertComputed(value, (rows) => {
    const callers = new Map<string, string[]>();
    for (const row of rows) {
      for (const target of row.all) callers.getOrInsertComputed(target, () => []).push(row.path);
    }
    return callers;
  });
  return { value: index.get(path) ?? [], ...coverage };
}
