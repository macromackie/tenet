import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { Effect, Schema } from "effect";
import {
  DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  Digest,
  fingerprint,
  hashBytes,
  SnapshotInvalidError,
} from "../snapshot/index.ts";
import { directory, read, regular, stat } from "./files.ts";
import { decode } from "./report.ts";
import { atomic, fence, type Store } from "./sqlite.ts";
import type { Lease } from "../check/index.ts";

const maxPayload = 16 * 1024 ** 2;
const maxHeader = 1024;
const capacity = 64 * 1024 ** 2;
const entryLimit = 8192;
const Manifest = Schema.Struct({
  format: Schema.Literal("tenet.summary/1"),
  identity: DerivedSummaryIdentity,
  digest: Digest,
  size: Schema.Natural.check(Schema.isLessThanOrEqualTo(maxPayload)),
  compressed: Digest,
});
const Envelope = Schema.Struct({ manifest: Manifest, seal: Digest });
const identityOf = Schema.decodeUnknownSync(DerivedSummaryIdentity, { onExcessProperty: "error" });

function pack(identity: DerivedSummaryIdentity, bytes: Uint8Array, digest: Digest) {
  const payload = deflateRawSync(bytes, { level: 3 });
  const manifest = Manifest.make({
    format: "tenet.summary/1",
    identity,
    digest,
    size: bytes.length,
    compressed: hashBytes(payload),
  });
  const header = Schema.encodeSync(Schema.fromJsonString(Envelope))({
    manifest,
    seal: fingerprint(manifest),
  });
  return Buffer.concat([Buffer.from(header + "\n"), payload]);
}

function unpack(raw: Buffer, key: Digest) {
  const end = raw.subarray(0, maxHeader).indexOf(10);
  assert(end > 0);
  const { manifest, seal } = decode(Envelope, raw.subarray(0, end));
  assert.equal(fingerprint(manifest), seal);
  assert.equal(fingerprint(manifest.identity), key);
  const payload = raw.subarray(end + 1);
  assert.equal(hashBytes(payload), manifest.compressed);
  const bytes = inflateRawSync(payload, { maxOutputLength: maxPayload });
  assert.equal(bytes.length, manifest.size);
  assert.equal(hashBytes(bytes), manifest.digest);
  return bytes;
}

function load(base: string, key: Digest) {
  const file = join(directory(base), key.slice(3));
  assert(regular(file).size <= maxPayload + maxHeader);
  return read(file);
}

function install(base: string, key: Digest, data: Buffer) {
  const temp = join(base, ".tmp-" + randomUUID());
  const dest = join(base, key.slice(3));
  if (stat(dest)) regular(dest);
  writeFileSync(temp, data, { flag: "wx", mode: 0o600 });
  renameSync(temp, dest);
}

function evict(base: string, limit: number) {
  const entries = [];
  let bytes = 0;
  for (const name of readdirSync(base)) {
    const file = join(base, name);
    if (/^\.tmp-[0-9a-f-]{36}$/u.test(name) && stat(file)?.isFile()) unlinkSync(file);
    if (!/^[0-9a-f]{64}$/u.test(name)) continue;
    const { size, mtimeMs } = regular(file);
    entries.push({ file, size, mtimeMs });
    bytes += size;
  }
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
  for (const [i, entry] of entries.entries()) {
    if (bytes <= limit && entries.length - i <= entryLimit) break;
    unlinkSync(entry.file);
    bytes -= entry.size;
  }
}

function invalid(cause: unknown) {
  return new SnapshotInvalidError({ message: "Invalid derived summary", cause });
}

export function summaryReader(s: Store, pending?: ReadonlyMap<Digest, Buffer>) {
  const base = join(s.base, "summaries");
  let hits = 0;
  const read: DerivedSummaryStoreShape["read"] = (identity) =>
    Effect.try({
      try: () => {
        const key = fingerprint(identityOf(identity));
        const buffered = pending?.get(key);
        if (buffered) return unpack(buffered, key);
        const data = unpack(load(base, key), key);
        hits++;
        return data;
      },
      catch: invalid,
    }).pipe(Effect.catch(() => Effect.succeed(null)));
  return {
    read,
    hits: () => hits,
    reset: () => {
      hits = 0;
    },
  };
}

export function summaries(s: Store, limit = capacity) {
  const base = join(s.base, "summaries");
  const pending = { records: new Map<Digest, Buffer>(), size: 0 };
  const reader = summaryReader(s, pending.records);
  function reset() {
    pending.records.clear();
    pending.size = 0;
    reader.reset();
  }
  const store = {
    read: reader.read,
    write: (input, bytes) =>
      Effect.try({
        try: () => {
          const identity = identityOf(input);
          const digest = hashBytes(bytes);
          if (bytes.length > maxPayload) return digest;
          const key = fingerprint(identity);
          const data = pack(identity, bytes, digest);
          const next = pending.size + data.length - (pending.records.get(key)?.length ?? 0);
          if (
            next <= limit &&
            data.length <= maxPayload + maxHeader &&
            pending.records.size < entryLimit
          ) {
            pending.records.set(key, data);
            pending.size = next;
          }
          return digest;
        },
        catch: invalid,
      }),
  } satisfies DerivedSummaryStoreShape;
  const flush = (lease: Lease) => persist(s, lease, base, pending, limit);
  return { store, flush, reset, hits: reader.hits };
}

function persist(
  s: Store,
  lease: Lease,
  base: string,
  pending: { records: Map<Digest, Buffer>; size: number },
  limit: number,
) {
  return Effect.try({
    try: () => {
      if (!pending.size) return;
      atomic(s, () => {
        fence(s, lease);
        directory(base, true);
        for (const [key, data] of pending.records) install(base, key, data);
        evict(base, limit);
        pending.records.clear();
        pending.size = 0;
      });
    },
    catch: invalid,
  });
}
