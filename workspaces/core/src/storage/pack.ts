import { strict as assert } from "node:assert";
import { hashBytes, type Digest } from "../snapshot/index.ts";

// Each pack follows manifest order, omitting content already frozen on an earlier side.
export function pack(files: ReadonlyMap<Digest, Uint8Array>) {
  const chunks: Uint8Array[] = [];
  for (const data of files.values()) {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    chunks.push(size, data);
  }
  return Bun.zstdCompressSync(Buffer.concat(chunks));
}

export function unpack(packed: Uint8Array, files: Map<Digest, Uint8Array>) {
  const raw = Bun.zstdDecompressSync(packed);
  let offset = 0;
  while (offset < raw.length) {
    const size = raw.readUInt32BE(offset);
    offset += 4;
    assert(size <= raw.length - offset, "Truncated source pack");
    const source = raw.subarray(offset, offset + size);
    const digest = hashBytes(source);
    assert(!files.has(digest), "Duplicate source");
    files.set(digest, source);
    offset += size;
  }
}
