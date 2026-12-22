import { Effect } from "effect";

export const cached = Effect.fnUntraced(function* <K extends string, T, E>(
  map: Map<K, Effect.Effect<T, E>>,
  key: K,
  load: Effect.Effect<T, E>,
  limit: number,
) {
  const hit = map.get(key);
  if (hit) return yield* hit;
  const memo = yield* Effect.cached(load);
  const value = map.getOrInsert(key, memo);
  const oldest = map.keys().next().value;
  if (oldest !== undefined && map.size > limit) map.delete(oldest);
  return yield* value.pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => {
        if (map.get(key) === value) map.delete(key);
      }),
    ),
  );
});
