import { isDeepStrictEqual } from "node:util";
import { Effect, Schema, Struct } from "effect";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { corrupt, decode, encode, io } from "./errors.ts";
import { packReport, expandReport } from "./report.ts";
import { canonical, Entries, restoreProofs } from "./shared.ts";
import type { ObjectFiles } from "./objects.ts";

export function compress(text: string) {
  return io(() => Buffer.from(Bun.zstdCompressSync(Buffer.from(text))).toString("base64"));
}

export function inflate(text: string) {
  return Effect.try({
    try: () => {
      const bytes = Buffer.from(text, "base64");
      if (bytes.toString("base64") !== text) return null;
      return new TextDecoder("utf-8", { fatal: true }).decode(Bun.zstdDecompressSync(bytes));
    },
    catch: (cause) => corrupt("Damaged compressed data", cause),
  }).pipe(
    Effect.flatMap((s) =>
      s === null ? Effect.fail(corrupt("Invalid base64")) : Effect.succeed(s),
    ),
  );
}

const Block = Schema.Struct({
  schema: Schema.Literals(["tenet.objects/2", "tenet.objects/3", "tenet.objects/4"]),
  data: Schema.String,
});
const Index = Schema.Struct({
  schema: Schema.Literals(["tenet.storage/2", "tenet.storage/3"]),
  end: E.End,
  overlay: Schema.optionalKey(Schema.Literal(true)),
  block: K.Digest,
  reused: Schema.optionalKey(Schema.Array(Schema.Natural).check(Schema.isUnique())),
  metadata: Schema.String,
  inventory: Schema.optionalKey(
    Schema.Struct({ items: Schema.Array(Schema.Struct({ id: K.Digest, cell: Schema.String })) }),
  ),
  compressed: Schema.Boolean,
});
const Payload = Schema.fromJsonString(
  Schema.Struct({ keys: Schema.Array(Schema.String), entries: Schema.String }),
);
const JsonText = Schema.fromJsonString(K.Json);

function intern(table: Map<string, number>, value: unknown) {
  return table.getOrInsert(JSON.stringify(value), table.size);
}

const block = Effect.fnUntraced(function* (run: E.Sealed) {
  const { rows, reused } = yield* canonical(run);
  const json = JSON.stringify(rows);
  const data = yield* compress(json);
  yield* Effect.annotateCurrentSpan({
    proofBytes: Buffer.byteLength(json),
    blockBytes: data.length,
  });
  const value = { schema: "tenet.objects/4", data } satisfies typeof Block.Type;
  return { value, key: K.fingerprint(json), reused };
});

const resolveKeys = Effect.fnUntraced(function* (entries: string, values: K.Json[]) {
  let missing = false;
  const data: unknown = yield* Effect.try({
    try: () =>
      JSON.parse(entries, (name, value: unknown) => {
        if (name !== "key") return value;
        if (typeof value !== "number" || values[value] === undefined) {
          missing = true;
          return null;
        }
        return values[value];
      }),
    catch: (cause) => corrupt("Invalid key dictionary", cause),
  });
  if (missing) return yield* corrupt("Missing key");
  return data;
});

export const blockDigest = Effect.fnUntraced(function* (value: K.Json) {
  if (Schema.is(Block)(value) && value.schema !== "tenet.objects/2") {
    const block = yield* decode(Block, value);
    return K.fingerprint(yield* inflate(block.data));
  }
  return K.fingerprint(value);
});

const unpack = Effect.fnUntraced(function* (files: ObjectFiles, index: typeof Index.Type) {
  const { block: key, reused } = index;
  if (files.size !== 1) return yield* corrupt("Unexpected block index");
  const raw = yield* decode(Schema.fromJsonString(Block), files.get(key)?.text);
  const json = yield* inflate(raw.data);
  const shared = raw.schema !== "tenet.objects/2";
  const direct = raw.schema === "tenet.objects/4";
  if (direct !== (index.schema === "tenet.storage/3")) return yield* corrupt("Wrong block version");
  if (shared !== !!reused || K.fingerprint(shared ? json : raw) !== key)
    return yield* corrupt("Block checksum mismatch");
  if (direct)
    return yield* restoreProofs(yield* decode(Schema.fromJsonString(Entries), json), reused ?? []);
  return yield* legacy(json, reused ?? []);
});

const legacy = Effect.fnUntraced(function* (json: string, reused: readonly number[]) {
  const { keys, entries } = yield* decode(Payload, json);
  const values: K.Json[] = [];
  for (const key of keys) values.push(yield* decode(K.Json, yield* resolveKeys(key, values)));
  const data = yield* resolveKeys(entries, values);
  const rows = yield* decode(Entries, data);
  return yield* restoreProofs(rows, reused);
});

const Metadata = Schema.fromJsonString(
  Schema.Struct({
    manifest: K.Json,
    dictionary: Schema.Array(Schema.String),
    rows: Schema.Array(Schema.Tuple([Schema.Natural, Schema.String, Schema.NullOr(Schema.String)])),
  }),
);

const compact = Effect.fnUntraced(function* (manifest: E.Manifest) {
  const dictionary = new Map<string, number>();
  const { items, ...inventory } = manifest.inventory;
  const rows = items.map((item) => {
    const { subject, target } = item;
    const descriptor = Struct.omit(item, ["id", "subject", "target"]);
    return [intern(dictionary, descriptor), subject, subject === target ? null : target] as const;
  });
  const json = yield* encode(Metadata, {
    manifest: { ...manifest, inventory: { ...inventory, items: [] } },
    dictionary: [...dictionary.keys()],
    rows,
  });
  return yield* compress(json);
});

const expand = Effect.fnUntraced(function* (text: string) {
  const payload = yield* decode(Metadata, yield* inflate(text));
  const manifest = yield* decode(E.Manifest, payload.manifest);
  if (manifest.inventory.items.length) return yield* corrupt("Unexpected inventory rows");
  const descriptors = yield* Effect.forEach(payload.dictionary, (s) =>
    decode(Schema.fromJsonString(Schema.JsonObject), s),
  );
  const items = [];
  for (const [index, subject, target] of payload.rows) {
    const descriptor = descriptors[index];
    if (!descriptor) return yield* corrupt("Invalid inventory reference");
    const { cell, clause, scope } = descriptor;
    if (typeof cell !== "string" || typeof clause !== "string" || typeof scope !== "string")
      return yield* corrupt("Invalid inventory descriptor");
    const id = K.fingerprint({ cell, clause, subject, scope });
    items.push({ ...descriptor, cell, id, subject, target: target ?? subject });
  }
  return { ...manifest, inventory: { ...manifest.inventory, items } };
});

// Small plain reports have a matching index for readers that need only claim identities.
function inventoryIndex(items: readonly { id: K.Digest; cell: string }[]) {
  return { items: items.map(({ id, cell }) => ({ id, cell })) };
}
export const pack = Effect.fnUntraced(function* (run: E.Sealed) {
  const { value, key, reused } = yield* block(run);
  const metadata = yield* compact(run.manifest);
  const compressed = run.bytes.length > 65536;
  const bytes = compressed ? JSON.stringify(yield* compress(yield* packReport(run))) : run.bytes;
  const manifest = yield* encode(Schema.fromJsonString(Index), {
    schema: "tenet.storage/3",
    end: run.manifest.end,
    ...(run.report.schema === "tenet.check/2" && run.report.overlay ? { overlay: true } : {}),
    block: key,
    reused,
    ...(compressed ? {} : { inventory: inventoryIndex(run.manifest.inventory.items) }),
    metadata,
    compressed,
  });
  return { bytes, manifest, key, value };
});

export const openBlock = Effect.fnUntraced(function* (
  text: string,
  bytes: string,
  files: ObjectFiles,
) {
  const header = yield* decode(JsonText, text);
  if (!Schema.is(Index)(header)) {
    const objects = new Map<K.Digest, K.Json>();
    for (const [key, file] of files) objects.set(key, yield* decode(JsonText, file.text));
    return { bytes, meta: header, objects };
  }
  const index = yield* decode(Index, header);
  const meta = yield* expand(index.metadata);
  if (
    !index.compressed &&
    !isDeepStrictEqual(index.inventory, inventoryIndex(meta.inventory.items))
  )
    return yield* corrupt("Invalid inventory index");
  if (index.end !== meta.end) return yield* corrupt("Invalid publication status");
  const objects = yield* unpack(files, index);
  if (index.compressed) {
    bytes = yield* inflate(yield* decode(Schema.fromJsonString(Schema.String), bytes));
    if (index.reused) bytes = yield* expandReport(bytes, meta.inventory.items, objects);
  }
  return { bytes, meta, objects };
});
