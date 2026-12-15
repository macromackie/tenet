import { Effect, Schema } from "effect";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import type { Graph, Resolution } from "./index.ts";
import { Path, Text } from "./decode.ts";
import { sources } from "./source.ts";

const Neighbors = Schema.Struct({
  path: Path,
  all: Schema.Array(Path),
  runtime: Schema.Array(Path),
  gaps: Schema.Array(Text),
});
type Neighbors = typeof Neighbors.Type;
export const Adjacency = Schema.Array(Neighbors);
export type Adjacency = typeof Adjacency.Type;

export const adjacency = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  imports: Graph["imports"],
) {
  const value: Neighbors[] = [];
  const gaps = new Set<string>();
  for (const path of yield* sources(view, read)) {
    const result = yield* read.get(imports, path);
    const all = new Set<string>();
    const runtime = new Set<string>();
    for (const edge of result.value) {
      if (!edge.to) continue;
      all.add(edge.to);
      if (!edge.erased) runtime.add(edge.to);
    }
    value.push({ path, all: [...all], runtime: [...runtime], gaps: result.gaps });
    for (const gap of result.gaps) gaps.add(gap);
  }
  return { value, gaps: [...gaps] };
});

const indexes = new WeakMap<Adjacency, Map<string, string[]>>();

export function incoming({ value, gaps }: Resolution<Adjacency>, path: string) {
  const index = indexes.getOrInsertComputed(value, (rows) => {
    const callers = new Map<string, string[]>();
    for (const row of rows) {
      for (const target of row.all) callers.getOrInsertComputed(target, () => []).push(row.path);
    }
    return callers;
  });
  return { value: index.get(path) ?? [], gaps };
}
