import { Effect } from "effect";
import { bytes, Consultation, parse, problem, type ReviewJob } from "../../check/index.ts";
import { hashBytes, type Digest } from "../../snapshot/index.ts";

type Reader = Pick<ReviewJob["store"], "get">;
const { ResultManifest } = Consultation;

type Writer = Pick<ReviewJob["store"], "put" | "putMany">;

export function objectBatch() {
  const items: Uint8Array[] = [];
  const ids: Digest[] = [];
  function stage(data: Uint8Array) {
    const id = hashBytes(data);
    items.push(data);
    ids.push(id);
    return id;
  }
  function result(data: Uint8Array) {
    const chunks: Digest[] = [];
    for (let i = 0; i < data.length; i += 65536) chunks.push(stage(data.subarray(i, i + 65536)));
    return stage(
      bytes({ format: ResultManifest.fields.format.literal, size: data.length, chunks }),
    );
  }
  const flush = Effect.fnUntraced(function* (store: Writer) {
    const stored = store.putMany
      ? yield* store.putMany(items)
      : yield* Effect.forEach(items, (item) => store.put(item));
    if (stored.length !== ids.length || ids.some((id, i) => stored[i] !== id))
      return yield* problem("Invalid stored result");
  });
  return { result, text: (text: string) => stage(new TextEncoder().encode(text)), flush };
}
export type ObjectBatch = ReturnType<typeof objectBatch>;

export const verified = Effect.fnUntraced(function* (store: Reader, id: Digest) {
  const data = yield* store.get(id);
  if (hashBytes(data) !== id) return yield* problem("Damaged result");
  return data;
});

export const loadResult = Effect.fnUntraced(function* (store: Reader, id: Digest) {
  const manifest = yield* parse(ResultManifest, yield* verified(store, id));
  const chunks = yield* Effect.forEach(manifest.chunks, (d) => verified(store, d), {
    concurrency: 4,
  });
  const data = Buffer.concat(chunks);
  if (data.length !== manifest.size) return yield* problem("Incomplete result");
  return data;
});
