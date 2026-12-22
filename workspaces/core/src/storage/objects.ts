import { join, dirname } from "node:path";
import { strict as assert } from "node:assert";
import { constants, fstatSync, ftruncateSync, rmSync, writeFileSync } from "node:fs";
import { Schema } from "effect";
import { Digest, hashBytes } from "../snapshot/index.ts";
import type { Verified } from "./verified.ts";
import type { Lease } from "../check/index.ts";
import { all, one, atomic, fence, type Store } from "./sqlite.ts";
import { directory, handle, readRange, regular, stat, stamp, sync } from "./files.ts";
import { locations, sealJournal, type Journal } from "./sessions.ts";
import type { Compressed } from "./frames.ts";
import { PackReader } from "./pack.ts";

export function packed({ store, path, id }: { store: Store; path: string; id: Digest }) {
  const load = () => (store.packs ??= new PackReader()).read({ path, id });
  return store.verified ? store.verified.reader.read(id, path, load) : load();
}

const Run = Schema.Struct({ id: Schema.String });
function publishedObject({ store, id }: { store: Store; id: Digest }) {
  const run = one(
    store,
    Run,
    `SELECT id FROM runs CROSS JOIN run_objects ON run=id
     WHERE state='published' AND digest=? ORDER BY seq DESC LIMIT 1`,
    id,
  );
  if (!run) return;
  const dir = locations(store, run.id).final;
  return packed({ store, path: join(directory(dir), "objects.pack"), id });
}

export function get({ store, id }: { store: Store; id: Digest }): Buffer {
  const data =
    store.verified?.reader.cached(id) ??
    store.log?.read({ digest: id, registry: store.verified }) ??
    publishedObject({ store, id });
  assert(data, "Missing stored object");
  return data;
}

export function references({ store, run }: { store: Store; run: string }) {
  return all(
    store,
    Schema.Struct({ digest: Digest }),
    "SELECT digest FROM run_objects WHERE run=? ORDER BY digest",
    run,
  ).map(({ digest }) => digest);
}
export function pin({ store, run, digest }: { store: Store; run: string; digest: Digest }) {
  store.db.query("INSERT OR IGNORE INTO run_objects VALUES(?,?)").run(run, digest);
}
export function flushObjects(store: Store) {
  const count = store.log?.flush() ?? 0;
  if (store.verified) store.verified.fsyncs += count;
  return count;
}

function reusable({ store, digest }: { store: Store; digest: Digest }) {
  if (store.log?.records.has(digest) || store.verified?.reader.has(digest)) return true;
  return !!publishedObject({ store, id: digest });
}

function write({ store, run, data }: { store: Store; run: string; data: Uint8Array }) {
  assert(store.log);
  const digest = store.verified?.reader.digest(data) ?? hashBytes(data);
  if (!reusable({ store, digest })) store.log.append({ digest, data });
  register(store, run, digest, data.length);
  return digest;
}

function register(store: Store, run: string, digest: Digest, length: number) {
  store.db.query("INSERT OR IGNORE INTO objects VALUES(?,?,'blob')").run(digest, length);
  pin({ store, run, digest });
}

// Keep the entire checkpoint in this log so recovery needs no external producer.
export function checkpointJournal(store: Store, active: string) {
  const log = store.log;
  assert(log);
  return sealJournal(active, (data) => {
    const digest = store.verified?.reader.digest(data) ?? hashBytes(data);
    if (!log.records.has(digest)) log.append({ digest, data });
    return digest;
  });
}
export function registerJournal(store: Store, run: string, journal: Journal) {
  for (const id of journal.objects) {
    const record = store.log?.records.get(id);
    assert(record, "Missing journal object");
    register(store, run, id, record.length);
  }
}

export function batch<A>({
  store,
  work,
  lease,
}: {
  store: Store;
  work: (writer: { put: (data: Uint8Array) => Digest; run: string }) => A;
  lease?: Lease | undefined;
}) {
  using log = store.log?.checkpoint();
  const result = atomic(store, () => {
    const run = fence(store, lease);
    return work({ put: (data) => write({ store, run, data }), run });
  });
  log?.commit();
  return result;
}

export function put({ store, data }: { store: Store; data: Uint8Array }) {
  return batch({ store, work: ({ put }) => put(data) });
}

export function putMany({ store, items }: { store: Store; items: readonly Uint8Array[] }) {
  return batch({ store, work: ({ put }) => items.map(put) });
}

const magic = Buffer.from("TOL1");
const end = Buffer.from("END1");
const headerSize = 44;

type RecordRange = { offset: number; length: number };

function header({ digest, length }: { digest: Digest; length: number }) {
  const bytes = Buffer.alloc(headerSize);
  magic.copy(bytes);
  bytes.write(digest.slice(3), 4, "hex");
  bytes.writeUInt32BE(length, 36);
  bytes.writeUInt32BE(Bun.hash.crc32(bytes.subarray(0, 40)), 40);
  return bytes;
}

export class ObjectLog {
  closed?: import("./closed.ts").Prepared;
  journal?: Journal;
  private prepared?: { frames: Compressed; version: string };

  prepare(frames: Compressed, version: string) {
    assert.equal(stamp({ path: this.path }), version, "Changed object log");
    this.prepared = { frames, version };
  }

  takeFrames() {
    if (!this.prepared) return;
    assert.equal(stamp({ path: this.path }), this.prepared.version, "Changed object log");
    const { frames } = this.prepared;
    delete this.prepared;
    return frames;
  }
  readonly records = new Map<Digest, RecordRange>();
  private file?: ReturnType<typeof handle>;
  private size = 0;
  private syncDirectory = true;
  dirty = false;

  constructor(readonly path: string) {}

  // SQLite rolls back references on a failed commit. Drop the matching log tail too.
  checkpoint() {
    const { size, dirty } = this;
    let committed = false;
    return {
      commit: () => {
        committed = true;
      },
      [Symbol.dispose]: () => {
        if (committed) return;
        this.dirty = dirty;
        if (this.size === size) return;
        assert(this.file);
        ftruncateSync(this.file.fd, size);
        for (const [id, record] of this.records) if (record.offset >= size) this.records.delete(id);
        this.size = size;
      },
    };
  }

  replay() {
    if (!stat(this.path)) return;
    const { size } = regular(this.path);
    this.file = handle(this.path, constants.O_RDWR | constants.O_APPEND);
    const fd = this.file.fd;
    while (this.size + headerSize <= size) {
      const bytes = readRange(fd, this.size, headerSize);
      const digest: Digest = `b3:${bytes.toString("hex", 4, 36)}`;
      const length = bytes.readUInt32BE(36);
      assert(bytes.equals(header({ digest, length })), "Invalid log header");
      const offset = this.size + headerSize;
      const next = offset + length + end.length;
      if (next > size) break;
      const payload = readRange(fd, offset, length + end.length);
      assert(payload.subarray(length).equals(end), "Invalid log sentinel");
      assert.equal(hashBytes(payload.subarray(0, length)), digest, "Corrupted log record");
      this.records.set(digest, { offset, length });
      this.size = next;
    }
    if (this.size !== size) ftruncateSync(fd, this.size);
    this.dirty = true;
  }

  append({ digest, data }: { digest: Digest; data: Uint8Array }) {
    if (this.prepared) this.takeFrames();
    if (!this.file) {
      directory(dirname(this.path));
      this.file = handle(
        this.path,
        constants.O_CREAT | constants.O_EXCL | constants.O_APPEND | constants.O_RDWR,
      );
    }
    const { fd } = this.file;
    const info = fstatSync(fd);
    assert(info.nlink === 1 && info.size === this.size, "Changed object log");
    const record = Buffer.concat([header({ digest, length: data.length }), data, end]);
    const offset = this.size + headerSize;
    // Reserve the tail first so the batch can truncate even a partial write.
    this.size += record.length;
    writeFileSync(fd, record);
    this.records.set(digest, { offset, length: data.length });
    this.dirty = true;
  }

  read({ digest, registry }: { digest: Digest; registry: Verified | null }) {
    const record = this.records.get(digest);
    if (!record) return;
    assert(this.file);
    const bytes = readRange(this.file.fd, record.offset, record.length);
    if (!registry?.reader.matches(digest, bytes)) {
      const actual = registry?.reader.digest(bytes) ?? hashBytes(bytes);
      assert.equal(actual, digest, "Corrupted log record");
    }
    return bytes;
  }

  flush() {
    if (!this.dirty) return 0;
    assert(this.file);
    const info = regular(this.path);
    const current = fstatSync(this.file.fd);
    assert(info.ino === current.ino && info.dev === current.dev && info.size === this.size);
    sync(this.path);
    if (this.syncDirectory) sync(dirname(this.path));
    const count = this.syncDirectory ? 2 : 1;
    this.syncDirectory = false;
    this.dirty = false;
    return count;
  }

  [Symbol.dispose]() {
    this.close();
  }

  close() {
    this.file?.[Symbol.dispose]();
    delete this.file;
  }
}

export function discardLog({ store, id }: { store: Store; id: string }) {
  const path = locations(store, id).active + ".objects.log";
  if (store.log?.path === path) {
    store.log.close();
    delete store.log;
  }
  // Recovery removes any log whose unlink was lost after the visibility commit.
  if (stat(path)?.isFile()) rmSync(path, { force: true });
}
