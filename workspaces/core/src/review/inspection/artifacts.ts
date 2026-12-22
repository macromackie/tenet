import { Effect } from "effect";
import { bytes, Consultation, parse, problem, type ReviewJob } from "../../check/index.ts";
import { hashBytes, type Digest } from "../../snapshot/index.ts";

type Reader = Pick<ReviewJob["store"], "get">;
const { ResultManifest } = Consultation;

export const saveResult = Effect.fnUntraced(function* (
  store: ReviewJob["store"],
  data: Uint8Array,
) {
  const chunks: Digest[] = [];
  for (let i = 0; i < data.length; i += 65536)
    chunks.push(yield* store.put(data.subarray(i, i + 65536)));
  const format = ResultManifest.fields.format.literal;
  return yield* store.put(bytes({ format, size: data.length, chunks }));
});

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
