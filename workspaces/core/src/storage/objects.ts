import { join } from "node:path";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { linkSync, unlinkSync, readdirSync } from "node:fs";
import { Schema } from "effect";
import { Digest, hashBytes, isDigest } from "../snapshot/index.ts";
import { all, atomic, fence, type Store } from "./sqlite.ts";
import { directory, read, create, stat, sync } from "./files.ts";
const marker = Buffer.from("TZ01");
function encode(data: Uint8Array) {
  if (data.length < 4096) return data;
  const packed = Bun.zstdCompressSync(data);
  return packed.length + marker.length < data.length ? Buffer.concat([marker, packed]) : data;
}

export function objectPath(s: Store, id: Digest) {
  assert(isDigest(id), "Invalid object digest");
  return join(directory(join(s.base, "objects")), id.slice(3));
}
export function get(s: Store, id: Digest) {
  const path = objectPath(s, id);
  const load = () => readObject(path, id);
  return s.verified ? s.verified.reader.read(id, path, load) : load();
}
function readObject(path: string, id: Digest) {
  const raw = read(path);
  if (!raw.subarray(0, 4).equals(marker) || hashBytes(raw) === id) {
    assert.equal(hashBytes(raw), id, "Corrupted record");
    return raw;
  }
  const data = Bun.zstdDecompressSync(raw.subarray(4));
  assert.equal(hashBytes(data), id, "Corrupted record");
  return data;
}
export function references(s: Store, run: string) {
  return all(
    s,
    Schema.Struct({ digest: Digest }),
    "SELECT digest FROM run_objects WHERE run=? ORDER BY digest",
    run,
  ).map((x) => x.digest);
}
export function pin(s: Store, run: string, digest: Digest) {
  s.db.query("INSERT OR IGNORE INTO run_objects VALUES(?,?)").run(run, digest);
}
export function put(s: Store, data: Uint8Array) {
  return atomic(s, () => {
    const run = fence(s);
    const digest = hashBytes(data),
      path = objectPath(s, digest);
    let size = stat(path)?.size;
    if (size !== undefined) {
      recoverLink(s, path);
      get(s, digest);
    } else {
      const temp = path + "." + randomUUID();
      const raw = encode(data);
      size = raw.length;
      create(temp, raw);
      linkSync(temp, path);
      unlinkSync(temp);
      sync(join(s.base, "objects"));
      if (s.verified) s.verified.fsyncs += 2;
    }
    s.db.query("INSERT OR IGNORE INTO objects VALUES(?,?,'blob')").run(digest, size);
    pin(s, run, digest);
    return digest;
  });
}

function recoverLink(s: Store, path: string) {
  const existing = stat(path);
  if (!existing?.isFile() || existing.nlink !== 2) return;
  const base = directory(join(s.base, "objects"));
  for (const name of readdirSync(base)) {
    const candidate = join(base, name);
    if (!temporary(path, candidate)) continue;
    const temp = stat(candidate);
    if (temp?.isFile() && temp.ino === existing.ino && temp.dev === existing.dev) {
      unlinkSync(candidate);
      sync(base);
      return;
    }
  }
}

function temporary(path: string, candidate: string) {
  return (
    candidate.startsWith(path + ".") &&
    Schema.is(Schema.String.check(Schema.isUUID()))(candidate.slice(path.length + 1))
  );
}
