import { Effect } from "effect";
import { cached } from "./cache.ts";
import { problem } from "../../check/index.ts";
import type { View } from "../../contracts/index.ts";
import type { GraphOp } from "../journal/protocol.ts";
const resolve = Effect.fnUntraced(function* (
  { graph }: View,
  op: typeof GraphOp.Type,
  input: string,
) {
  const lookup: Effect.Effect<
    import("../../graph/index.ts").Resolution<unknown>,
    import("../../graph/index.ts").GraphError
  > = op === "closure" ? graph.closure([input]) : graph[op](input);
  const { value, gaps } = yield* lookup.pipe(Effect.mapError((e) => problem(e.message)));
  const items = Array.isArray(value) ? value : [value];
  return { items, gaps };
});
type Lookup = ReturnType<typeof resolve>;
const queries = new WeakMap<View, Map<string, Lookup>>();
export const query = Effect.fn("tenet.review.graph")(function* (
  view: View,
  op: typeof GraphOp.Type,
  input: string,
) {
  const memo = queries.getOrInsertComputed(view, () => new Map<string, Lookup>());
  const key = JSON.stringify([view.snapshot.id, op, input]);
  return yield* cached(memo, key, resolve(view, op, input), 8);
});
