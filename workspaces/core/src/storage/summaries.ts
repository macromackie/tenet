import { strict as assert } from "node:assert";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import {
  DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  type Digest,
  fingerprint,
  hashBytes,
  SnapshotInvalidError,
} from "../snapshot/index.ts";
import { atomic, fence, type Store } from "./sqlite.ts";
import type { Lease } from "../check/index.ts";
import { Shards, compress, expand, maxRecords, rowBytes } from "./summary-shards.ts";

const capacity = 512 * 1024 ** 2;
const identityOf = Schema.decodeUnknownSync(DerivedSummaryIdentity, { onExcessProperty: "error" });

function invalid(cause: unknown) {
  return new SnapshotInvalidError({ message: "Invalid derived summary", cause });
}

export function summaryReader(s: Store, pending?: ReadonlyMap<Digest, Buffer>) {
  const base = join(s.base, "summaries");
  let shards = new Shards(base);
  const read: DerivedSummaryStoreShape["read"] = (identity, corrupt) =>
    Effect.try({
      try: () => {
        const key = fingerprint(identityOf(identity));
        const buffered = pending?.get(key);
        return buffered ? expand(key, buffered) : shards.get(key, corrupt);
      },
      catch: invalid,
    }).pipe(
      Effect.catch(() =>
        Effect.sync(() => {
          corrupt?.();
          return null;
        }),
      ),
    );
  return {
    read,
    reset: () => {
      shards = new Shards(base);
    },
    publish: (records: ReadonlyMap<Digest, Buffer>, limit: number) =>
      shards.publish(records, limit),
  };
}

function record(misses: Map<string, number>, family: string, outcome: string) {
  const reason = family + "." + outcome;
  misses.set(reason, (misses.get(reason) ?? 0) + 1);
}
export function summaries(s: Store, limit = capacity) {
  const pending = new Map<Digest, Buffer>();
  let size = 0;
  let hits = 0;
  const misses = new Map<string, number>();
  const reader = summaryReader(s, pending);
  function reset() {
    pending.clear();
    size = hits = 0;
    misses.clear();
    reader.reset();
  }
  const store = {
    read: reader.read,
    observe: (family, outcome) => {
      if (outcome === "hit") hits++;
      else record(misses, family, outcome);
    },
    write: (input, bytes) =>
      Effect.try({
        try: () => {
          const key = fingerprint(identityOf(input));
          const data = compress(key, bytes);
          const old = pending.get(key);
          const next = size + data.length + (old ? -old.length : rowBytes);
          assert(next <= limit && (old || pending.size < maxRecords), "Summary capacity exceeded");
          pending.set(key, data);
          size = next;
          return hashBytes(bytes);
        },
        catch: invalid,
      }),
  } satisfies DerivedSummaryStoreShape;
  const flush = (lease: Lease) =>
    Effect.try({
      try: () => {
        if (!pending.size) return;
        atomic(s, () => {
          fence(s, lease);
          reader.publish(pending, limit);
          pending.clear();
          size = 0;
        });
      },
      catch: invalid,
    }).pipe(Effect.withSpan("tenet.storage.summaryFlush"));
  return { store, flush, reset, hits: () => hits, misses: () => Object.fromEntries(misses) };
}
