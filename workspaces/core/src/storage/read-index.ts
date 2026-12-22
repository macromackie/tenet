import { Database } from "bun:sqlite";
import { Effect, Schedule } from "effect";
import { strict as assert } from "node:assert";
import { io } from "./errors.ts";
import { stamp, existing, read, stat } from "./files.ts";
import { validateIndex, type Store } from "./sqlite.ts";
import { Verified } from "./verified.ts";

// SQLite can create sidecars or update shared reader marks even on a read-only
// connection. Give it a private image through the last committed WAL frame.
function checksum(wal: Buffer) {
  const magic = wal.readUInt32BE(0);
  assert(magic === 0x377f0682 || magic === 0x377f0683);
  const word = magic & 1 ? wal.readUInt32BE.bind(wal) : wal.readUInt32LE.bind(wal);
  let a = 0,
    b = 0;
  return {
    add({ start, bytes }: { start: number; bytes: number }) {
      for (let i = start; i < start + bytes; i += 8) {
        a = (a + word(i) + b) >>> 0;
        b = (b + word(i + 4) + a) >>> 0;
      }
    },
    verify(offset: number) {
      assert(
        a === wal.readUInt32BE(offset) && b === wal.readUInt32BE(offset + 4),
        "Invalid WAL checksum",
      );
    },
  };
}

function committed({ wal, page }: { wal: Buffer; page: number }) {
  const sum = checksum(wal);
  sum.add({ start: 0, bytes: 24 });
  sum.verify(24);
  assert.equal(wal.readUInt32BE(4), 3007000);
  assert.equal(wal.readUInt32BE(8), page);
  const salt = wal.readBigUInt64BE(16);
  const frame = page + 24;
  let end = 0,
    size = 0;
  for (let i = 32; i + frame <= wal.length; i += frame) {
    // A checkpoint can restart a WAL without truncating the old generation.
    if (wal.readBigUInt64BE(i + 8) !== salt) break;
    sum.add({ start: i, bytes: 8 });
    sum.add({ start: i + 24, bytes: page });
    sum.verify(i + 16);
    assert(wal.readUInt32BE(i) > 0);
    const pages = wal.readUInt32BE(i + 4);
    if (pages) {
      end = i + frame;
      size = pages * page;
    }
  }
  return { end, size };
}

function capture(index: string) {
  const log = index + "-wal";
  const before = stamp({ path: index });
  const generation = stat(log) ? stamp({ path: log }) : null;
  const db = read(index);
  const wal = generation ? read(log) : null;
  assert.equal(stamp({ path: index }), before);
  assert.equal(stat(log) ? stamp({ path: log }) : null, generation);
  return { db, wal };
}

function image(index: string) {
  const { db, wal } = capture(index);
  assert.equal(db.toString("latin1", 0, 16), "SQLite format 3\0");
  const page = db.readUInt16BE(16) === 1 ? 65536 : db.readUInt16BE(16);
  assert(page >= 512 && !(page & (page - 1)) && db.length % page === 0);
  assert.equal(db.readUInt16BE(18), 0x0202);
  if (!wal?.length) return db;
  const { end, size } = committed({ wal, page });
  if (!end) return db;
  assert(size <= db.length + end);
  const result = Buffer.alloc(size);
  db.copy(result);
  for (let i = 32; i < end; i += page + 24) {
    const offset = (wal.readUInt32BE(i) - 1) * page;
    if (offset < size) wal.copy(result, offset, i + 24, i + 24 + page);
  }
  return result;
}

function snapshotBytes(index: string) {
  assert(!stat(index + "-journal"));
  const bytes = image(index);
  // Deserialized databases have no WAL file. Only the private copy changes.
  bytes.writeUInt16BE(0x0101, 18);
  return bytes;
}

const openSnapshot = Effect.fnUntraced(function* (root: string) {
  const files = yield* io(() => existing(root));
  if (!files) return null;
  const bytes = yield* io(() => snapshotBytes(files.index));
  return { base: files.base, bytes };
});

export const snapshotIndex = Effect.fnUntraced(function* (root: string) {
  // Retry briefly if a concurrent SQLite close checkpoints or removes -wal/-shm mid-read.
  const captured = yield* openSnapshot(root).pipe(
    Effect.retry({ times: 4, schedule: Schedule.spaced("10 millis") }),
  );
  if (!captured) return null;
  const db = yield* Effect.acquireRelease(
    io(() => Database.deserialize(captured.bytes, { readonly: true, strict: true })),
    (db) => io(() => db.close()).pipe(Effect.orDie),
  );
  const s: Store = { base: captured.base, db, verified: new Verified(), lease: null };
  yield* io(() => validateIndex(s));
  return s;
});
