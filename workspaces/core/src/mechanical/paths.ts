import { Effect } from "effect";
import type { View } from "../contracts/index.ts";
import * as K from "../kernel/index.ts";

type Paths = readonly string[];
type Snapshot = View["snapshot"];
type Decode = Effect.Effect<Paths, K.KernelError>;

const vectors = new WeakMap<Snapshot, Map<string, Decode>>();
const digests = new WeakMap<Paths, K.Digest>();

export function pathDigest(paths: Paths) {
  return digests.getOrInsertComputed(paths, () => K.fingerprint(paths));
}

const canonical = Effect.fnUntraced(function* (snapshot: Snapshot, paths: Paths) {
  const unique = new Set<string>();
  for (const raw of paths) {
    const path = yield* snapshot.file.input(raw);
    if (unique.has(path))
      return yield* new K.QueryInvalidError({ message: "Duplicate input: " + path });
    unique.add(path);
  }
  return Object.freeze([...unique].sort());
});

export const planPaths = Effect.fnUntraced(function* (snapshot: Snapshot, paths: Paths) {
  const index = vectors.getOrInsertComputed(snapshot, () => new Map());
  const key = JSON.stringify(paths);
  const known = index.get(key);
  if (known) return yield* known;
  const decode = yield* Effect.cached(
    canonical(snapshot, paths).pipe(Effect.onInterrupt(() => Effect.sync(() => index.delete(key)))),
  );
  return yield* index.getOrInsert(key, decode);
});
