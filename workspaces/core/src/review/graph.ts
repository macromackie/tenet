import { Effect } from "effect";
import { diff, hunks, Manifest, SnapshotMissingBlobError } from "../snapshot/index.ts";
import type { View } from "../contracts/index.ts";
import { parse, problem, type ReviewJob } from "../check/index.ts";
import { type GraphOp } from "./protocol.ts";
const resolve = Effect.fnUntraced(function* (
  { graph }: View,
  op: typeof GraphOp.Type,
  input: string,
) {
  const lookup: Effect.Effect<
    import("../graph/index.ts").Resolution<unknown>,
    import("../graph/index.ts").GraphError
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
  const hit = memo.get(key);
  if (hit) return yield* hit;
  const lookup = yield* Effect.cached(resolve(view, op, input));
  const task = memo.getOrInsert(key, lookup);
  const oldest = memo.keys().next().value;
  if (oldest && memo.size > 8) memo.delete(oldest);
  return yield* task.pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => {
        if (memo.get(key) === task) memo.delete(key);
      }),
    ),
  );
});
export const changes = Effect.fn("tenet.review.diff")(function* (
  job: ReviewJob,
  previous: boolean,
  path?: string,
) {
  const { base, head } = job.project.revision;
  const old = job.previous;
  if (previous && !old) return yield* problem("Previous comparison unavailable");
  const before =
    previous && old ? yield* parse(Manifest, yield* old.get(old.seal.head)) : base.manifest;
  const changes = diff(before, head.manifest);
  if (!path)
    return {
      items: changes.map(({ kind, before, after }) => ({
        kind,
        before: before?.path,
        after: after?.path,
      })),
      gaps: [],
    };
  const change = changes.find((c) => c.before?.path === path || c.after?.path === path);
  if (!change) return yield* problem("Path is outside this comparison");
  const lines = [];
  let next: string | null = null;
  do {
    const chunk: import("../snapshot/index.ts").DiffPage = yield* hunks(
      change,
      (id) => {
        if (id === change.after?.entry?.hash) return head.bytes(id);
        if (!previous || !old) return base.bytes(id);
        return old
          .get(id)
          .pipe(
            Effect.mapError(
              () => new SnapshotMissingBlobError({ message: "Historical bytes unavailable" }),
            ),
          );
      },
      next,
    ).pipe(Effect.mapError((e) => problem(e.message)));
    if (chunk.gaps.length) return yield* problem(chunk.gaps.join(", "));
    lines.push(...chunk.lines);
    next = chunk.next;
  } while (next !== null);
  return { items: lines, gaps: [] };
});
