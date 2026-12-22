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

// In-flight callers share one load. Only completed values count against retained bytes.
export function bounded<T>(maxEntries: number, maxBytes: number, size: (value: T) => number) {
  const pending = new Map<string, Effect.Effect<T>>();
  const values = new Map<string, { value: T; bytes: number }>();
  let retained = 0;
  function insert(key: string, value: T) {
    const bytes = size(value);
    if (bytes > maxBytes) return;
    retained += bytes;
    values.set(key, { value, bytes });
    while (values.size > maxEntries || retained > maxBytes) {
      const oldest = values.entries().next().value;
      if (!oldest) break;
      retained -= oldest[1].bytes;
      values.delete(oldest[0]);
    }
  }
  return Effect.fnUntraced(function* (key: string, load: Effect.Effect<T>) {
    const hit = values.get(key);
    if (hit) {
      values.delete(key);
      values.set(key, hit);
      return hit.value;
    }
    const running = pending.get(key);
    if (running) return yield* running;
    const memo = yield* Effect.cached(
      load.pipe(
        Effect.tap((value) => Effect.sync(() => insert(key, value))),
        Effect.ensuring(Effect.sync(() => pending.delete(key))),
      ),
    );
    return yield* pending.getOrInsert(key, memo);
  });
}
