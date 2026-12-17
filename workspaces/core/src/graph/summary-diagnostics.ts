import { Effect, Option, Schema } from "effect";
import {
  type DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  hashBytes,
  fingerprint,
} from "../snapshot/index.ts";

const decoder = new TextDecoder("utf-8", { fatal: true });
const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
export const limit = 8 * 1024 ** 2;

export function seal(identity: DerivedSummaryIdentity, bytes: Uint8Array) {
  return fingerprint([identity, hashBytes(bytes)]);
}

function unpack<A>(identity: DerivedSummaryIdentity, bytes: Uint8Array, schema: Schema.Codec<A>) {
  const size = identity.key.length;
  if (bytes.length <= size) return "truncated";
  if (bytes.length > limit) return "oversized";
  const body = bytes.subarray(size);
  if (decoder.decode(bytes.subarray(0, size)) !== seal(identity, body)) return "seal";
  const parsed = parse(decoder.decode(body));
  if (Option.isNone(parsed)) return "json";
  const value = parsed.value;
  if (!valid(schema, value)) return "schema";
  return { value };
}

// Preserve the original JSON property order after decoding these data-only schemas.
function valid<A>(schema: Schema.Codec<A>, value: unknown): value is A {
  return Option.isSome(Schema.decodeUnknownOption(schema, { onExcessProperty: "error" })(value));
}

export const restore = Effect.fnUntraced(function* <A>(
  store: DerivedSummaryStoreShape,
  family: string,
  identity: DerivedSummaryIdentity,
  schema: Schema.Codec<A>,
) {
  let reason = "absent";
  const result = yield* Effect.result(
    store.read(identity, () => {
      reason = "corrupt-shard";
    }),
  );
  if (result._tag === "Failure" || !result.success) {
    store.observe?.(family, result._tag === "Failure" ? "read-failed" : reason);
    return;
  }
  const bytes = result.success;
  const decoded = yield* Effect.try(() => unpack(identity, bytes, schema)).pipe(
    Effect.orElseSucceed(() => "invalid-encoding"),
  );
  store.observe?.(family, typeof decoded === "string" ? decoded : "hit");
  return typeof decoded === "string" ? undefined : decoded;
});
