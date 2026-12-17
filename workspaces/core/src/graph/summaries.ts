import { Effect, Option, Schema } from "effect";
import { version as parserVersion } from "oxc-parser/package.json";
import {
  type DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  type Digest,
  type Json,
  type Snapshot,
  fingerprint,
  hashBytes,
} from "../snapshot/index.ts";
import { analysisSources } from "./implementation.ts" with { type: "macro" };
import type { Language } from "./model.ts";

export const extractorVersion = 18;
export const parserOptions = Object.freeze({});
const extractor = fingerprint([extractorVersion, parserVersion, parserOptions]);
const implementationDigest = fingerprint(["analysis", analysisSources(), Bun.version]);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const limit = 8 * 1024 * 1024;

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
const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const stringify = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Json));

// These are data schemas. Validate in place to preserve the producer's JSON property order.
function valid<A>(schema: Schema.Codec<A>, input: unknown): input is A {
  return Option.isSome(Schema.decodeUnknownOption(schema, strict)(input));
}

// The store authenticates the producer. The prefix also detects damaged or swapped payloads.
function seal(identity: DerivedSummaryIdentity, bytes: Uint8Array) {
  return fingerprint([identity, hashBytes(bytes)]);
}

function unpack<A>(identity: DerivedSummaryIdentity, bytes: Uint8Array, schema: Schema.Codec<A>) {
  const size = identity.key.length;
  if (bytes.length <= size || bytes.length > limit) return;
  const body = bytes.subarray(size);
  if (decoder.decode(bytes.subarray(0, size)) !== seal(identity, body)) return;
  const parsed = parse(decoder.decode(body));
  if (Option.isNone(parsed)) return;
  const value = parsed.value;
  if (!valid(schema, value)) return;
  freeze(value);
  return value;
}

function pack<A>(identity: DerivedSummaryIdentity, value: A, schema: Schema.Codec<A>) {
  if (Option.isNone(Schema.encodeOption(schema, strict)(value))) return;
  const json = stringify(value);
  if (Option.isNone(json) || json.value.length > limit) return;
  const body = encoder.encode(json.value);
  const header = encoder.encode(seal(identity, body));
  if (header.length + body.length > limit) return;
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header);
  bytes.set(body, header.length);
  return bytes;
}

const reuse = Effect.fnUntraced(function* <A, E>(
  store: DerivedSummaryStoreShape,
  identity: DerivedSummaryIdentity,
  schema: Schema.Codec<A>,
  compute: Effect.Effect<A, E>,
) {
  const bytes = yield* store.read(identity).pipe(Effect.orElseSucceed(() => null));
  if (bytes) {
    const known = yield* Effect.try(() => unpack(identity, bytes, schema)).pipe(
      Effect.orElseSucceed(() => undefined),
    );
    if (known !== undefined) return known;
  }
  const value = yield* compute;
  if (!store.write) return value;
  const packed = yield* Effect.try(() => pack(identity, value, schema)).pipe(
    Effect.orElseSucceed(() => undefined),
  );
  if (packed) yield* store.write(identity, packed).pipe(Effect.ignore);
  return value;
});

export type Summary = <A, E>(
  options: Json,
  schema: Schema.Codec<A>,
  compute: Effect.Effect<A, E>,
) => Effect.Effect<A, E>;

export function summaries(store: DerivedSummaryStoreShape) {
  let repository: Digest | null = null;
  const analysis: Summary = (options, schema, compute) => {
    const key = fingerprint(["tenet.analysis/1", implementationDigest, repository, options]);
    const identity = {
      schema: "tenet.analysis/1",
      key,
      producer: implementationDigest,
      extractor,
    } as const;
    return reuse(store, identity, schema, compute);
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
      const identity = {
        schema: "tenet.syntax/1",
        key,
        producer: implementationDigest,
        extractor,
      } as const;
      return reuse(store, identity, schema, compute);
    };
  }
  return { analysis, bind, local };
}
