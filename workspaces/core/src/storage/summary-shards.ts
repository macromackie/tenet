import { Option } from "effect";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import {
  openSync,
  closeSync,
  readSync,
  constants,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { type Digest, hashBytes, isDigest } from "../snapshot/index.ts";
import { directory, regular, read, stat } from "./files.ts";

export const maxPayload = 8 * 1024 ** 2;
export const maxRecords = 131072;
const maxShard = maxPayload + 65536;
const groupSize = 128;
export const rowBytes = 36;

function binary(hash: Digest) {
  return Buffer.from(hash.slice(3), "hex");
}

export function compress(key: Digest, bytes: Uint8Array) {
  assert(bytes.length <= maxPayload);
  const payload = deflateRawSync(bytes, { level: 3 });
  const seal = hashBytes(Buffer.concat([binary(key), payload]));
  return Buffer.concat([binary(seal), payload]);
}

export function expand(key: Digest, data: Buffer) {
  const payload = data.subarray(32);
  const seal = hashBytes(Buffer.concat([binary(key), payload]));
  assert(data.subarray(0, 32).equals(binary(seal)));
  return inflateRawSync(payload, { maxOutputLength: maxPayload });
}

type Shard = { file: string; size: number; count: number; time: number };
type Slice = { shard: Shard; start: number; end: number };

function listing(base: string, cleanup = false) {
  const shards: Shard[] = [];
  if (!stat(base)) return shards;
  for (const name of readdirSync(directory(base))) {
    const file = join(base, name);
    if (cleanup && /^\.tmp-[0-9a-f-]{36}$/u.test(name) && stat(file)?.isFile()) unlinkSync(file);
    const match = /^[0-9a-f]{64}(?:\.([0-9]{1,3}))?$/u.exec(name);
    if (!match) continue;
    const { size, mtimeMs } = regular(file);
    shards.push({ file, size, time: mtimeMs, count: Number(match[1] ?? 1) });
  }
  return shards.sort((a, b) => a.time - b.time);
}

// Only read the fixed-width index until a query actually needs a record.
function index(shard: Shard) {
  const { file, count, size } = shard;
  assert(count > 0 && count <= groupSize && size <= maxShard);
  const header = Buffer.alloc(count * rowBytes);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  using fileHandle = {
    fd,
    [Symbol.dispose]() {
      closeSync(fd);
    },
  };
  assert.equal(readSync(fileHandle.fd, header), header.length);
  const name =
    count === 1 ? header.toString("hex", 0, 32) : hashBytes(header).slice(3) + "." + count;
  assert.equal(basename(file), name);
  const slices = new Map<Digest, Slice>();
  let start = header.length;
  for (let i = 0; i < header.length; i += rowBytes) {
    const key = "b3:" + header.toString("hex", i, i + 32);
    const end = start + header.readUInt32LE(i + 32);
    assert(isDigest(key) && !slices.has(key) && end > start + 32 && end <= size);
    slices.set(key, { shard, start, end });
    start = end;
  }
  assert.equal(start, size);
  return slices;
}

const readIndex = Option.liftThrowable(index);

export class Shards {
  private readonly slices = new Map<Digest, Slice>();
  private readonly buffers = new Map<string, Buffer>();
  readonly active = new Set<string>();
  private size = 0;
  private loaded = false;
  private damaged = false;
  private readonly damagedKeys = new Set<string>();
  constructor(private readonly base: string) {}

  private load() {
    for (const shard of listing(this.base)) {
      const result = readIndex(shard);
      if (Option.isSome(result)) {
        for (const [key, slice] of result.value) this.slices.set(key, slice);
      } else {
        if (shard.count === 1) this.damagedKeys.add("b3:" + basename(shard.file));
        else this.damaged = true;
      }
    }
    this.loaded = true;
  }

  get(key: Digest, corrupt?: () => void) {
    if (!this.loaded) this.load();
    const slice = this.slices.get(key);
    if (!slice) {
      if (this.damaged || this.damagedKeys.has(key)) corrupt?.();
      return null;
    }
    const { shard, start, end } = slice;
    const data = this.buffer(shard);
    const bytes = expand(key, data.subarray(start, end));
    this.active.add(shard.file);
    return bytes;
  }

  private buffer(shard: Shard) {
    const { file, size, count } = shard;
    const known = this.buffers.get(file);
    if (known) return known;
    assert.equal(regular(file).size, size);
    const data = read(file);
    assert.equal(data.length, size);
    if (count === 1) return data;
    this.size += data.length;
    this.buffers.set(file, data);
    while (this.size > 64 * 1024 ** 2) {
      const first = this.buffers.entries().next();
      if (first.done) break;
      this.size -= first.value[1].length;
      this.buffers.delete(first.value[0]);
    }
    return data;
  }

  publish(records: ReadonlyMap<Digest, Buffer>, limit: number) {
    directory(this.base, true);
    let group = new Map<Digest, Buffer>();
    let bytes = 0;
    for (const [key, data] of records) {
      const size = rowBytes + data.length;
      if (group.size >= groupSize || bytes + size > maxShard) {
        this.install(group);
        group = new Map();
        bytes = 0;
      }
      group.set(key, data);
      bytes += size;
    }
    if (group.size) this.install(group);
    this.evict(limit);
  }

  private install(group: Map<Digest, Buffer>) {
    const header = Buffer.alloc(group.size * rowBytes);
    let offset = 0;
    for (const [key, data] of group) {
      binary(key).copy(header, offset);
      header.writeUInt32LE(data.length, offset + 32);
      offset += rowBytes;
    }
    const name =
      group.size === 1
        ? header.toString("hex", 0, 32)
        : hashBytes(header).slice(3) + "." + group.size;
    const file = join(this.base, name);
    const temp = join(this.base, ".tmp-" + randomUUID());
    if (stat(file)) regular(file);
    const data = Buffer.concat([header, ...group.values()]);
    writeFileSync(temp, data, { flag: "wx", mode: 0o600 });
    renameSync(temp, file);
    this.active.add(file);
    if (this.loaded) {
      for (const [key, slice] of index({ file, size: data.length, count: group.size, time: 0 }))
        this.slices.set(key, slice);
      this.size -= this.buffers.get(file)?.length ?? 0;
      this.buffers.delete(file);
    }
  }

  private evict(limit: number) {
    const entries = listing(this.base, true);
    let bytes = entries.reduce((sum, s) => sum + s.size, 0);
    let records = entries.reduce((sum, s) => sum + s.count, 0);
    // Keep both lease flushes and every shard read in this generation ahead of older work.
    entries.sort((a, b) => Number(this.active.has(a.file)) - Number(this.active.has(b.file)));
    for (const shard of entries) {
      if (bytes <= limit && records <= maxRecords) break;
      unlinkSync(shard.file);
      bytes -= shard.size;
      records -= shard.count;
    }
  }
}
