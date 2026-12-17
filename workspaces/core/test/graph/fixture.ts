import { Effect } from "effect";
import { capture } from "../../src/snapshot/index.ts";
import { createGraph, makeParseCache, type ParseCache } from "../../src/graph/index.ts";
import { fixture } from "../fixture.ts";
export const graphAt = Effect.fnUntraced(function* (root: string, cache?: ParseCache) {
  return yield* createGraph((yield* capture(root, null)).head, cache ?? (yield* makeParseCache()));
});
export const graphOf = Effect.fnUntraced(function* (files: Record<string, string>) {
  return yield* graphAt(yield* fixture(files));
});

export const cachedGraph = Effect.fnUntraced(function* (files: Record<string, string>) {
  const cache = yield* makeParseCache();
  const graph = yield* graphAt(yield* fixture(files), cache);
  return { cache, graph };
});
export function rustGraph(lib: string, files: Record<string, string> = {}) {
  return graphOf({
    "Cargo.toml": '[package]\nname="app"\nversion="0.1.0"',
    "src/lib.rs": lib,
    ...files,
  });
}
