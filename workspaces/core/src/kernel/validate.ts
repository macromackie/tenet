import { Effect, Option, Schema } from "effect";
import { type KernelError, QueryInvalidError } from "./errors.ts";
import { Digest, fingerprint, Json, queryId } from "./fingerprint.ts";
import type { PersistenceAdapter, Query } from "./index.ts";

export function decodeSchema<I>(schema: Schema.ConstraintDecoder<I>) {
  const decode = Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" });
  return (raw: unknown): Effect.Effect<I, KernelError> =>
    Effect.mapError(
      decode(raw),
      (cause) => new QueryInvalidError({ message: cause.message, cause }),
    );
}

// Persisted records must reject extra fields even under the default Schema decoder.
function exact<const F extends Record<string, Schema.Codec<unknown>>>(fields: F) {
  const shape = Schema.Struct(fields);
  const decode = Schema.decodeUnknownOption(shape, { onExcessProperty: "error" });
  return Schema.declare(
    (raw): raw is typeof shape.Type => Schema.is(Json)(raw) && Option.isSome(decode(raw)),
  );
}

export const Key = exact({ name: Schema.String, version: Schema.Finite, input: Json });
export type Key = typeof Key.Type;
export const Dependency = exact({ key: Key, hash: Digest });
export type Dependency = typeof Dependency.Type;
export const Memo = exact({
  key: Key,
  hash: Digest,
  value: Json,
  deps: Schema.Array(Dependency),
}).check(
  Schema.makeFilter(({ key, deps }) => {
    const seen = new Set([queryId(key)]);
    for (const dep of deps) {
      const id = queryId(dep.key);
      if (seen.has(id)) return "Repeated or recursive dependency";
      seen.add(id);
    }
    return true;
  }),
);
export type Memo = typeof Memo.Type;

const decodeMemo = decodeSchema(Memo);

export function loadMemo<O extends Json>(
  cache: PersistenceAdapter,
  id: Digest,
  key: Key,
  query: Pick<Query<Json, O>, "output" | "reusable">,
) {
  return Effect.gen(function* () {
    const memo = yield* decodeMemo(yield* cache.load(id, key));
    if (queryId(memo.key) !== id || fingerprint(memo.value) !== memo.hash) return;
    const value = yield* query.output(memo.value);
    if (!Schema.is(Json)(value) || fingerprint(value) !== memo.hash) return;
    if (query.reusable?.(value) === false) return;
    return { ...memo, value };
  }).pipe(Effect.catch(() => Effect.succeed(undefined)));
}
