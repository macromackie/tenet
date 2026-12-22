import { Effect, Option, Schema } from "effect";
import {
  type DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  type Digest,
  type Json,
  type Snapshot,
  canonicalPath,
  fingerprint,
  hashBytes,
} from "../../snapshot/index.ts";
import type { Language } from "../syntax/file-schema.ts";
import { resolveTsConfig } from "./tsconfig.ts";
import { summaryRows } from "./summary-rows.ts";
import { analysisSources } from "./analysis-digest.ts" with { type: "macro" };

const { digest, parserVersion } = analysisSources();
export const extractorVersion = 23;
export const parserOptions = Object.freeze({});
const extractor = fingerprint([extractorVersion, parserVersion, parserOptions, digest]);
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
function pack<A>({ identity, family, path, schema }: SummaryInput<A>, value: A) {
  if (Option.isNone(Schema.encodeOption(schema, strict)(value))) return "schema-encode";
  const json = stringify(summaryRows(family, path, value, "encode"));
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
  input: SummaryInput<A>,
  compute: Effect.Effect<A, E>,
) {
  const { store, family, identity } = input;
  const known = yield* restore(input);
  if (known) {
    freeze(known.value);
    return known.value;
  }
  const value = yield* compute;
  if (!store.write) return value;
  const packed = yield* Effect.try(() => pack(input, value)).pipe(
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
  path?: string,
) => Effect.Effect<A, E>;

function identity({
  schema,
  key,
}: Pick<DerivedSummaryIdentity, "schema" | "key">): DerivedSummaryIdentity {
  return { schema, key, producer: implementationDigest, extractor };
}
export function summaries(store: DerivedSummaryStoreShape) {
  function bind(inputs: Json): Summary {
    const scope = fingerprint(inputs);
    return (options, schema, compute, family = "opportunities", path = "") => {
      const key = fingerprint([
        "tenet.analysis/1",
        implementationDigest,
        scope,
        family,
        path,
        options,
      ]);
      const id = identity({ schema: "tenet.analysis/1", key });
      return reuse({ store, family, identity: id, schema, path }, compute);
    };
  }
  function local(view: Snapshot, languageOf: (path: string) => Language | null) {
    return localSummaries(store, view, languageOf);
  }
  return { bind, local };
}

// Import edges depend on candidate presence, role settings and JSON validation.
// Rust also resolves symbols and inline modules across source files.
const resolverFile =
  /\.json$|(?:^|\/)(?:\.gitattributes|tenet\.toml|Cargo\.toml|pyproject\.toml)$/u;
const resolutionInputs = Effect.fnUntraced(function* (view: Snapshot) {
  const inherited = new Set<string>();
  for (const path of view.glob("**/tsconfig.json")) {
    const config = yield* resolveTsConfig(view, path);
    if (config.gaps.length) return { common: view.id, rust: view.id };
    for (const input of config.inputs ?? []) inherited.add(canonicalPath(view, input));
  }
  const rust: Digest[] = [];
  const topology = view.manifest.members.map(({ path, lane, entry }) => {
    if (!entry) return [path, lane, null];
    if (path.endsWith(".rs")) rust.push(entry.hash);
    const bind = entry.mode === "symlink" || resolverFile.test(path) || inherited.has(path);
    return [path, lane, entry.mode, bind ? entry.hash : null];
  });
  return { common: fingerprint(topology), rust: fingerprint(rust) };
});

function importSummaries(store: DerivedSummaryStoreShape, view: Snapshot) {
  let inputs: Effect.Success<ReturnType<typeof resolutionInputs>> | undefined;
  const load = resolutionInputs(view).pipe(
    Effect.orElseSucceed(() => ({ common: view.id, rust: view.id })),
  );
  return Effect.fnUntraced(function* <A, E>(
    family: string,
    path: string,
    schema: Schema.Codec<A>,
    compute: Effect.Effect<A, E>,
  ) {
    const entry = view.projectedFile(path);
    if (!entry || canonicalPath(view, path) !== path) return yield* compute;
    inputs ??= yield* load;
    const rust = path.endsWith(".rs") ? inputs.rust : null;
    const key = fingerprint(["imports/1", inputs.common, rust, path, entry]);
    const id = identity({ schema: "tenet.analysis/1", key });
    return yield* reuse({ store, family, identity: id, schema, path }, compute);
  });
}

function localSummaries(
  store: DerivedSummaryStoreShape,
  view: Snapshot,
  languageOf: (path: string) => Language | null,
) {
  function localIdentity(mode: string, path: string) {
    const entry = view.projectedFile(path);
    const language = languageOf(path);
    if (!entry || !language) return;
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
    return identity({ schema: "tenet.syntax/1", key });
  }
  function syntax<A, E>(
    mode: string,
    path: string,
    schema: Schema.Codec<A>,
    compute: Effect.Effect<A, E>,
  ) {
    const id = localIdentity(mode, path);
    return id ? reuse({ store, family: mode, identity: id, schema, path }, compute) : compute;
  }
  function read<A>(mode: string, path: string, schema: Schema.Codec<A>) {
    const id = localIdentity(mode, path);
    if (!id) return Effect.succeed(undefined);
    return restore({ store, family: mode, identity: id, schema, path });
  }
  return Object.assign(syntax, { read, imports: importSummaries(store, view) });
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const limit = 8 * 1024 ** 2;

type SummaryInput<A> = {
  identity: DerivedSummaryIdentity;
  schema: Schema.Codec<A>;
  store: DerivedSummaryStoreShape;
  family: string;
  path: string;
};
function unpack<A>({
  identity,
  bytes,
  schema,
  family,
  path,
}: SummaryInput<A> & { bytes: Uint8Array }) {
  const size = identity.key.length;
  if (bytes.length <= size) return "truncated";
  if (bytes.length > limit) return "oversized";
  const body = bytes.subarray(size);
  if (decoder.decode(bytes.subarray(0, size)) !== fingerprint([identity, hashBytes(body)]))
    return "seal";
  const parsed = parse(decoder.decode(body));
  if (Option.isNone(parsed)) return "json";
  const value = summaryRows(family, path, parsed.value, "decode");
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

const names = Schema.Array(Schema.String);
const imported = { specifier: Schema.String, imported: Schema.String };
export const CallerSummary = Schema.NullOr(
  Schema.Struct({
    imports: Schema.Array(
      Schema.Struct({ ...imported, local: Schema.String, namespace: Schema.Boolean }),
    ),
    typeImports: Schema.Array(Schema.Struct(imported)),
    wildcards: names,
    exports: Schema.Array(
      Schema.Struct({
        exported: Schema.String,
        local: Schema.NullOr(Schema.String),
        specifier: Schema.NullOr(Schema.String),
        imported: Schema.NullOr(Schema.String),
      }),
    ),
    dependents: Schema.Array(Schema.Tuple([Schema.String, names])),
    effects: names,
  }),
);

export function restoreCaller(data: typeof CallerSummary.Type) {
  if (!data) return null;
  const { dependents, effects, ...facts } = data;
  return { ...facts, dependents: new Map(dependents), effects: new Set(effects) };
}

export type CallerModel = NonNullable<ReturnType<typeof restoreCaller>>;
