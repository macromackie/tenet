import { Effect, Option, Schema } from "effect";
import {
  type DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  type Digest,
  type Json,
  type Snapshot,
  fingerprint,
  hashBytes,
} from "../snapshot/index.ts";
import type { Language } from "./model.ts";
import { analysisSources } from "./implementation.ts" with { type: "macro" };

const { digest, parserVersion } = analysisSources();
export const extractorVersion = 21;
export const parserOptions = Object.freeze({});
const extractor = fingerprint([extractorVersion, parserVersion, parserOptions]);
const implementationDigest = fingerprint(["analysis", digest, parserVersion, Bun.version]);
const encoder = new TextEncoder();

export function grammar(path: string, language: Language) {
  const suffix = /(?:\.d)?\.[^.]+$/u.exec(path)?.[0] ?? "";
  const sourceType = /\.[cm][jt]s$/u.test(path) ? suffix.slice(-3, -2) : "auto";
  return {
    suffix,
    inputs: [extractorVersion, parserVersion, parserOptions, language, suffix, sourceType],
  };
}

export function freeze(value: unknown) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
}

const strict = { onExcessProperty: "error" } as const;
const stringify = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Json));
function pack<A>(identity: DerivedSummaryIdentity, value: A, schema: Schema.Codec<A>) {
  if (Option.isNone(Schema.encodeOption(schema, strict)(value))) return "schema-encode";
  const json = stringify(value);
  if (Option.isNone(json)) return "not-json";
  if (json.value.length > limit) return "oversized";
  const body = encoder.encode(json.value);
  const header = encoder.encode(fingerprint([identity, hashBytes(body)]));
  if (header.length + body.length > limit) return "oversized";
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header);
  bytes.set(body, header.length);
  return bytes;
}

const reuse = Effect.fnUntraced(function* <A, E>(
  store: DerivedSummaryStoreShape,
  family: string,
  identity: DerivedSummaryIdentity,
  schema: Schema.Codec<A>,
  compute: Effect.Effect<A, E>,
) {
  const known = yield* restore({ store, family, identity, schema });
  if (known) {
    freeze(known.value);
    return known.value;
  }
  const value = yield* compute;
  if (!store.write) return value;
  const packed = yield* Effect.try(() => pack(identity, value, schema)).pipe(
    Effect.orElseSucceed(() => "encode-failed"),
  );
  if (typeof packed === "string") store.observe?.(family, packed);
  else
    yield* store
      .write(identity, packed)
      .pipe(Effect.catch(() => Effect.sync(() => store.observe?.(family, "write-failed"))));
  return value;
});

type Summary = <A, E>(
  options: Json,
  schema: Schema.Codec<A>,
  compute: Effect.Effect<A, E>,
  family?: string,
) => Effect.Effect<A, E>;

function identity({
  schema,
  key,
}: Pick<DerivedSummaryIdentity, "schema" | "key">): DerivedSummaryIdentity {
  return { schema, key, producer: implementationDigest, extractor };
}
export function summaries(store: DerivedSummaryStoreShape) {
  let repository: Digest | null = null;
  const analysis: Summary = (options, schema, compute, family = "opportunities") => {
    const key = fingerprint(["tenet.analysis/1", implementationDigest, repository, options]);
    return reuse(store, family, identity({ schema: "tenet.analysis/1", key }), schema, compute);
  };
  function bind(inputs: Json) {
    repository = fingerprint(inputs);
    return analysis;
  }
  function local(view: Snapshot, languageOf: (path: string) => Language | null) {
    return function syntax<A, E>(
      mode: string,
      path: string,
      schema: Schema.Codec<A>,
      compute: Effect.Effect<A, E>,
    ) {
      const entry = view.projectedFile(path);
      const language = languageOf(path);
      if (!entry || !language) return compute;
      const lane = view.file(path) ? "ordinary" : "generated";
      const key = fingerprint([
        "tenet.syntax/1",
        ...grammar(path, language).inputs,
        mode,
        path,
        entry.mode,
        lane,
        entry.hash,
      ]);
      return reuse(store, mode, identity({ schema: "tenet.syntax/1", key }), schema, compute);
    };
  }
  return { analysis, bind, local };
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const limit = 8 * 1024 ** 2;

type SummaryInput<A> = {
  identity: DerivedSummaryIdentity;
  schema: Schema.Codec<A>;
  store: DerivedSummaryStoreShape;
  family: string;
};
function unpack<A>({ identity, bytes, schema }: SummaryInput<A> & { bytes: Uint8Array }) {
  const size = identity.key.length;
  if (bytes.length <= size) return "truncated";
  if (bytes.length > limit) return "oversized";
  const body = bytes.subarray(size);
  if (decoder.decode(bytes.subarray(0, size)) !== fingerprint([identity, hashBytes(body)]))
    return "seal";
  const parsed = parse(decoder.decode(body));
  if (Option.isNone(parsed)) return "json";
  const value = parsed.value;
  // Keep the original JSON property order when decoding data-only schemas.
  const valid = (item: unknown): item is A =>
    Option.isSome(Schema.decodeUnknownOption(schema, strict)(item));
  if (!valid(value)) return "schema";
  return { value };
}
const restore = Effect.fnUntraced(function* <A>(input: SummaryInput<A>) {
  const { store, family, identity } = input;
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
  const decoded = yield* Effect.try(() => unpack({ ...input, bytes })).pipe(
    Effect.orElseSucceed(() => "invalid-encoding"),
  );
  store.observe?.(family, typeof decoded === "string" ? decoded : "hit");
  return typeof decoded === "string" ? undefined : decoded;
});
