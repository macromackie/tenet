import { strict as assert } from "node:assert";
import { Effect, Function, Schema } from "effect";
import { hashBytes, type Digest } from "../snapshot/index.ts";
import {
  bytes,
  records,
  type Archive,
  type ChecklistDoc,
  type EntryLink,
  type verifyInputs,
} from "../check/index.ts";
import { stamp } from "./files.ts";
import { unpack } from "./pack.ts";
import type { load, locate } from "./report.ts";
import type { Store } from "./sqlite.ts";
import { io } from "./errors.ts";

export type Verification = {
  doc: ChecklistDoc;
  roots: ReturnType<typeof verifyInputs>["roots"];
  links: readonly EntryLink[];
  pi: string;
  piBytes: number;
  sources: Map<Digest, Uint8Array>;
  receipts: Map<Digest, { object: Digest; receipt: typeof records.receipt.Type }>;
};

export function immutable<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

const validatedPlan = Schema.is(records.plan);

export class Verified {
  readonly reader = new ObjectReader();
  readonly reports = new Map<string, ReturnType<typeof load>>();
  readonly identities = new Map<string, ReturnType<typeof locate>>();
  readonly proofs = new Map<string, Verification>();
  private readonly values = Function.memoize(<A>(schema: Schema.ConstraintDecoder<A>) => {
    void schema;
    return new Map<Digest, A>();
  });
  readonly archives = new WeakMap<Archive, Verification>();
  readonly receipts = new Map<Digest, typeof records.receipt.Type>();
  readonly registered = new Map<Digest, Digest>();
  readonly pins = new Map<string, string>();
  archiveLoads = 0;
  decodes = 0;
  originChecks = 0;
  packWrites = 0;
  fsyncs = 0;
  private remaining = 96 * 1024 ** 2;

  rememberCurrent(plan: typeof records.plan.Type) {
    if (!validatedPlan(plan)) return;
    const raw = bytes(plan);
    const id = this.reader.digest(raw);
    this.retain(records.plan, id, raw, plan);
  }

  plan(id: Digest, raw: Buffer) {
    return this.lookup(records.plan, id, raw);
  }

  lookup<A>(schema: Schema.ConstraintDecoder<A>, id: Digest, raw: Uint8Array) {
    const value = this.values(schema).get(id);
    if (value !== undefined && this.reader.matches(id, raw)) return value;
    return;
  }

  retain<A>(schema: Schema.ConstraintDecoder<A>, id: Digest, raw: Uint8Array, value: A) {
    const cache = this.values(schema);
    if (!cache.has(id) && this.reader.matches(id, raw) && this.reserve(raw.length))
      cache.set(id, immutable(value));
  }

  reserve(size: number) {
    if (size > this.remaining) return false;
    this.remaining -= size;
    return true;
  }

  checkedJournals() {
    // The fence checks every file and nested directory, including empty ones.
    this.reader.fence();
    const sizes = new Map<string, number>();
    for (const { pi, piBytes } of this.proofs.values()) sizes.set(pi, piBytes);
    return sizes;
  }

  unpin(s: Store) {
    if (!this.pins.size) return;
    s.db
      .query("DELETE FROM pins WHERE token IN (SELECT value FROM json_each(?))")
      .run(JSON.stringify([...this.pins.values()]));
    this.pins.clear();
  }

  release(s: Store) {
    this.unpin(s);
    if (s.verified === this) s.verified = null;
  }
}

export function beginCheck(s: Store) {
  return Effect.acquireRelease(
    io(() => {
      assert(!s.verified, "Concurrent use of check reader");
      s.verified = new Verified();
      return s.verified;
    }),
    (registry) => io(() => registry.release(s)).pipe(Effect.orDie),
  ).pipe(Effect.asVoid);
}

// Only immutable objects may cross archive boundaries. Membership is still
// checked against the individual seal on every access.
class ObjectReader {
  private readonly blobs = new Map<Digest, { path: string | undefined; data: Buffer }>();
  private readonly packs = new Map<Digest, Map<Digest, Uint8Array>>();
  private readonly versions = new Map<string, string>();
  private remaining = 224 * 1024 ** 2;
  objects = 0;
  blake3Bytes = 0;

  observe(path: string) {
    const current = stamp({ path });
    assert.equal(this.versions.getOrInsert(path, current), current, "Changed archive object");
  }

  observed(path: string) {
    return this.versions.has(path);
  }

  has(id: Digest, path?: string) {
    const hit = this.blobs.get(id);
    if (!hit?.path || (path && path !== hit.path)) return false;
    this.observe(hit.path);
    return true;
  }

  cached(id: Digest, path?: string) {
    if (this.has(id, path)) return this.forPack(id);
    return;
  }

  // The publication fence rechecks all input paths before committing visibility.
  forPack(id: Digest) {
    const hit = this.blobs.get(id);
    if (hit?.path) return Buffer.from(hit.data);
    return;
  }

  read(id: Digest, path: string, load: () => Buffer) {
    const hit = this.cached(id, path);
    if (hit) return hit;
    this.observe(path);
    const data = load();
    this.observe(path);
    this.blake3Bytes += data.length;
    this.remember(id, path, data);
    return data;
  }

  rememberPack(path: string, objects: Map<Digest, Buffer>) {
    for (const [id, data] of objects) this.remember(id, path, data);
  }

  private remember(id: Digest, path: string, data: Buffer) {
    this.objects++;
    const known = this.blobs.get(id);
    if (known) {
      if (!known.path && known.data.equals(data)) known.path = path;
    } else if (data.length <= this.remaining) {
      this.remaining -= data.length;
      this.blobs.set(id, { path, data: Buffer.from(data) });
    }
  }

  // Only a fenced archive can supply bytes. Active writes can prove equality on readback.
  digest(data: Uint8Array) {
    if (data.length > this.remaining) return hashBytes(data);
    const owned = Buffer.from(data);
    const id = hashBytes(owned);
    if (!this.blobs.has(id)) {
      this.remaining -= owned.length;
      this.blobs.set(id, { path: undefined, data: owned });
    }
    return id;
  }

  matches(id: Digest, data: Uint8Array) {
    return this.blobs.get(id)?.data.equals(data) ?? false;
  }

  sourcePack(files: ReadonlyMap<Digest, Uint8Array>) {
    for (const [id, known] of this.packs) {
      if (sameSources(files, known) && this.has(id)) return { id, files: known };
    }
    return;
  }

  unpack(id: Digest, data: Buffer, sources: Map<Digest, Uint8Array>) {
    const matched = this.matches(id, data);
    let pack = matched ? this.packs.get(id) : undefined;
    if (!pack) {
      pack = new Map();
      unpack({ packed: data, files: pack });
      let size = 0;
      for (const source of pack.values()) size += source.length + 4;
      this.blake3Bytes += size - 4 * pack.size;
      if (matched && size <= this.remaining) {
        this.remaining -= size;
        this.packs.set(id, pack);
      }
    }
    for (const [digest, file] of pack) {
      assert(!sources.has(digest), "Duplicate source");
      sources.set(digest, file);
    }
  }

  fence() {
    for (const path of this.versions.keys()) this.observe(path);
  }
}

function sameSources(
  files: ReadonlyMap<Digest, Uint8Array>,
  known: ReadonlyMap<Digest, Uint8Array>,
) {
  if (known.size !== files.size) return false;
  const entries = known.entries();
  for (const [digest, data] of files) {
    const next = entries.next();
    if (next.done || next.value[0] !== digest || Buffer.compare(next.value[1], data) !== 0)
      return false;
  }
  return true;
}
