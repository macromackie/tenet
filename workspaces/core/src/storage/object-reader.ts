import { strict as assert } from "node:assert";
import { lstatSync } from "node:fs";
import type { Digest } from "../snapshot/index.ts";
import { unpack } from "./pack.ts";

export function stamp(path: string) {
  const f = lstatSync(path, { bigint: true });
  return [f.dev, f.ino, f.size, f.mode, f.nlink, f.ctimeNs].join("/");
}

// Only immutable objects may cross archive boundaries. Membership is still
// checked against the individual seal on every access.
export class ObjectReader {
  private readonly blobs = new Map<Digest, Buffer>();
  private readonly packs = new Map<Digest, Map<Digest, Uint8Array>>();
  private readonly versions = new Map<string, string>();
  private remaining = 64 * 1024 ** 2;
  objects = 0;
  blake3Bytes = 0;

  observe(path: string) {
    const current = stamp(path);
    assert.equal(this.versions.getOrInsert(path, current), current, "Changed archive object");
  }

  read(id: Digest, path: string, load: () => Buffer) {
    this.observe(path);
    const hit = this.blobs.get(id);
    if (hit) return hit;
    const data = load();
    this.observe(path);
    this.objects++;
    this.blake3Bytes += data.length;
    if (data.length <= this.remaining) {
      this.remaining -= data.length;
      this.blobs.set(id, data);
    }
    return data;
  }

  unpack(id: Digest, data: Buffer, sources: Map<Digest, Uint8Array>) {
    let pack = this.packs.get(id);
    if (!pack) {
      pack = new Map();
      unpack(data, pack);
      let size = 0;
      for (const source of pack.values()) size += source.length + 4;
      this.blake3Bytes += size - 4 * pack.size;
      if (size <= this.remaining) {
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
