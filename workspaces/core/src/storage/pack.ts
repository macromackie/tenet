import { strict as assert } from "node:assert";
import { constants, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Digest, hashBytes } from "../snapshot/index.ts";
import { handle, readRange, regular, sync, stamp } from "./files.ts";
import type { Verified } from "./verified.ts";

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

export function unpack({ packed, files }: { packed: Uint8Array; files: Map<Digest, Uint8Array> }) {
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

// The trailer stores the footer digest, its byte length and TPK1. The footer
// starts with the frame count, then fixed-width frame and member rows.
const target = 1024 ** 2;
const magic = Buffer.from("TPK1");
const trailerSize = 40;
const frameSize = 20;
const memberSize = 44;

type Frame = { offset: number; size: number; length: number; checksum: number };
type Member = { frame: Frame; offset: number; length: number };
type Directory = Map<Digest, Member>;

function binary(digest: Digest) {
  return Buffer.from(digest.slice(3), "hex");
}

function seal({ fd, frames, members }: { fd: number; frames: Buffer[]; members: Buffer[] }) {
  const count = Buffer.alloc(4);
  count.writeUInt32BE(frames.length);
  const footer = Buffer.concat([count, ...frames, ...members]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(footer.length);
  writeFileSync(fd, Buffer.concat([footer, binary(hashBytes(footer)), length, magic]));
}

export function writePack({
  dir,
  objects,
  read,
}: {
  dir: string;
  objects: readonly Digest[];
  read: (id: Digest) => Buffer;
}) {
  const path = join(dir, "objects.pack");
  using file = handle(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL);
  const frames: Buffer[] = [],
    members: Buffer[] = [],
    chunks: Buffer[] = [];
  let offset = 0,
    length = 0;
  function flush() {
    const packed = Bun.zstdCompressSync(Buffer.concat(chunks));
    const row = Buffer.alloc(frameSize);
    row.writeBigUInt64BE(BigInt(offset));
    row.writeUInt32BE(packed.length, 8);
    row.writeUInt32BE(length, 12);
    row.writeUInt32BE(Bun.hash.crc32(packed), 16);
    frames.push(row);
    writeFileSync(file.fd, packed);
    offset += packed.length;
    chunks.length = 0;
    length = 0;
  }
  for (const digest of objects) {
    const bytes = read(digest);
    if (chunks.length && length + bytes.length > target) flush();
    const row = Buffer.alloc(memberSize);
    binary(digest).copy(row);
    row.writeUInt32BE(frames.length, 32);
    row.writeUInt32BE(length, 36);
    row.writeUInt32BE(bytes.length, 40);
    members.push(row);
    chunks.push(bytes);
    length += bytes.length;
  }
  if (chunks.length) flush();
  seal({ fd: file.fd, frames, members });
  sync(path);
}

function frames({ footer, end }: { footer: Buffer; end: number }) {
  const count = footer.readUInt32BE();
  const rows: Frame[] = [];
  let offset = 0;
  for (let i = 0; i < count; i++) {
    const at = 4 + i * frameSize;
    assert.equal(footer.readBigUInt64BE(at), BigInt(offset));
    const size = footer.readUInt32BE(at + 8);
    const length = footer.readUInt32BE(at + 12);
    const checksum = footer.readUInt32BE(at + 16);
    assert(size && offset + size <= end, "Invalid frame size");
    rows.push({ offset, size, length, checksum });
    offset += size;
  }
  assert.equal(offset, end, "Unexpected pack bytes");
  return rows;
}

function members({ footer, rows }: { footer: Buffer; rows: Frame[] }) {
  const result: Directory = new Map();
  let index = -1,
    position = 0,
    previous = "";
  for (let at = 4 + rows.length * frameSize; at < footer.length; at += memberSize) {
    const digest: Digest = `b3:${footer.toString("hex", at, at + 32)}`;
    assert(digest > previous, "Unsorted pack");
    previous = digest;
    const frameIndex = footer.readUInt32BE(at + 32);
    if (frameIndex !== index) {
      assert.equal(frameIndex, index + 1);
      assert.equal(position, rows[index]?.length ?? 0);
      index = frameIndex;
      position = 0;
    }
    const frame = rows[frameIndex];
    const offset = footer.readUInt32BE(at + 36);
    const length = footer.readUInt32BE(at + 40);
    assert(frame && offset === position && offset + length <= frame.length, "Invalid member");
    result.set(digest, { frame, offset, length });
    position += length;
  }
  assert.equal(index + 1, rows.length);
  assert.equal(position, rows[index]?.length ?? 0);
  return result;
}

function directory({ fd, size }: { fd: number; size: number }) {
  const tail = size - trailerSize;
  assert(tail >= 4, "Truncated pack");
  const trailer = readRange(fd, tail, trailerSize);
  assert(trailer.subarray(36).equals(magic), "Invalid pack magic");
  const length = trailer.readUInt32BE(32);
  assert(length <= tail, "Invalid pack footer");
  const footer = readRange(fd, tail - length, length);
  assert(binary(hashBytes(footer)).equals(trailer.subarray(0, 32)), "Corrupt pack footer");
  return members({ footer, rows: frames({ footer, end: tail - length }) });
}

function expand({ fd, frame }: { fd: number; frame: Frame }) {
  const packed = readRange(fd, frame.offset, frame.size);
  assert.equal(Bun.hash.crc32(packed), frame.checksum, "Corrupt pack frame");
  const raw = Bun.zstdDecompressSync(packed);
  assert.equal(raw.length, frame.length, "Invalid frame length");
  return { frame, raw };
}

function extract({
  raw,
  id,
  member,
  registry,
}: {
  raw: Buffer;
  id: Digest;
  member: Member;
  registry?: Verified | null | undefined;
}) {
  const { offset, length } = member;
  const data = raw.subarray(offset, offset + length);
  if (!registry?.reader.matches(id, data)) assert.equal(hashBytes(data), id, "Corrupt pack member");
  return data;
}

export function verifyPack({
  path,
  ids,
  registry,
  staged,
}: {
  path: string;
  ids: readonly Digest[];
  registry: Verified | null;
  staged: boolean;
}) {
  const reader = staged ? undefined : registry?.reader;
  reader?.observe(path);
  const { size } = regular(path);
  using file = handle(path, constants.O_RDONLY);
  const index = directory({ fd: file.fd, size });
  assert.deepEqual([...index.keys()], ids, "Pack membership mismatch");
  const objects = new Map<Digest, Buffer>();
  let current: ReturnType<typeof expand> | undefined;
  for (const [id, member] of index) {
    if (current?.frame !== member.frame) current = expand({ fd: file.fd, frame: member.frame });
    objects.set(
      id,
      extract({ raw: current.raw, id, member, registry: staged ? registry : undefined }),
    );
  }
  reader?.observe(path);
  reader?.rememberPack(path, objects);
  return objects;
}

export class PackReader {
  private readonly indexes = new Map<string, { version: string; index: Directory }>();
  private current?: ReturnType<typeof expand>;

  read({ path, id }: { path: string; id: Digest }) {
    const version = stamp({ path });
    let cached = this.indexes.get(path);
    if (cached?.version !== version) {
      const { size } = regular(path);
      using file = handle(path, constants.O_RDONLY);
      cached = { version, index: directory({ fd: file.fd, size }) };
      this.indexes.set(path, cached);
    }
    const member = cached.index.get(id);
    assert(member, "Missing pack member");
    if (this.current?.frame !== member.frame) {
      using file = handle(path, constants.O_RDONLY);
      this.current = expand({ fd: file.fd, frame: member.frame });
    }
    return extract({ raw: this.current.raw, id, member });
  }
}
