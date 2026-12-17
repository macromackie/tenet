import { Effect, Option, Schema } from "effect";
import { version as parserVersion } from "oxc-parser/package.json";
import {
  type DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  type Digest,
  type Json,
  type Snapshot,
  fingerprint,
} from "../snapshot/index.ts";
import { analysisSources } from "./implementation.ts" with { type: "macro" };
import type { Language } from "./model.ts";

import { restore, limit, seal } from "./summary-diagnostics.ts";
export const extractorVersion = 19;
export const parserOptions = Object.freeze({});
const extractor = fingerprint([extractorVersion, parserVersion, parserOptions]);
const implementationDigest = fingerprint(["analysis", analysisSources(), Bun.version]);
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
  const header = encoder.encode(seal(identity, body));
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
  const known = yield* restore(store, family, identity, schema);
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

export type Summary = <A, E>(
  options: Json,
  schema: Schema.Codec<A>,
  compute: Effect.Effect<A, E>,
  family?: string,
) => Effect.Effect<A, E>;

export function summaries(store: DerivedSummaryStoreShape) {
  let repository: Digest | null = null;
  const analysis: Summary = (options, schema, compute, family = "opportunities") => {
    const key = fingerprint(["tenet.analysis/1", implementationDigest, repository, options]);
    const identity = {
      schema: "tenet.analysis/1",
      key,
      producer: implementationDigest,
      extractor,
    } as const;
    return reuse(store, family, identity, schema, compute);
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
      return reuse(store, mode, identity, schema, compute);
    };
  }
  return { analysis, bind, local };
}
