import { Effect } from "effect";
import { strict as assert } from "node:assert";
import type { Digest } from "../snapshot/index.ts";
import { problem } from "../check/index.ts";
import { io } from "./errors.ts";

export type FrameSource = { objects: readonly Digest[]; read(id: Digest): Buffer };
type Chunk = { ids: Digest[]; parts: Buffer[]; length: number };
type Frame = { ids: Digest[]; sizes: number[]; packed: Buffer };
export type Compressed = Map<Digest, Frame>;
const target = 1024 ** 2;

function* chunks({ objects, read }: FrameSource) {
  let frame: Chunk = { ids: [], parts: [], length: 0 };
  for (const id of objects) {
    const part = read(id);
    if (frame.ids.length && frame.length + part.length > target) {
      yield frame;
      frame = { ids: [], parts: [], length: 0 };
    }
    frame.ids.push(id);
    frame.parts.push(part);
    frame.length += part.length;
  }
  if (frame.ids.length) yield frame;
}

function raw({ parts, length }: Chunk) {
  const data = parts.length === 1 ? parts[0] : Buffer.concat(parts, length);
  assert(data);
  return data;
}

function encoded(frame: Chunk, packed: Buffer): Frame {
  return { ids: frame.ids, sizes: frame.parts.map((part) => part.length), packed };
}

function* compress(source: FrameSource) {
  for (const frame of chunks(source))
    yield encoded(frame, Bun.zstdCompressSync(raw(frame), { level: 1 }));
}

// Seal late additions in digest order. Readback still verifies every member of every frame.
export function* orderedFrames(source: FrameSource, prepared?: Compressed) {
  const { objects, read } = source;
  let start = 0;
  if (prepared) {
    for (let i = 0; i < objects.length; i++) {
      const id = objects[i];
      assert(id);
      const frame = prepared.get(id);
      if (!frame || !frame.ids.every((digest, n) => objects[i + n] === digest)) continue;
      if (start < i) yield* compress({ objects: objects.slice(start, i), read });
      yield frame;
      start = i + frame.ids.length;
      i = start - 1;
    }
  }
  if (start < objects.length) yield* compress({ objects: objects.slice(start), read });
}

export const prepareFrames = Effect.fn("tenet.storage.prepareFrames")(function* (
  source: FrameSource,
) {
  const prepared: Compressed = new Map();
  const iterator = chunks(source);
  let remaining = 48 * 1024 ** 2;
  while (remaining > 0) {
    const batch = yield* io(() => {
      const frames = [];
      for (let i = 0; i < 4; i++) {
        const next = iterator.next();
        if (next.done) break;
        frames.push(next.value);
        if (next.value.length > target) break;
      }
      return frames;
    });
    if (!batch.length) break;
    const results = yield* Effect.forEach(
      batch,
      (frame) =>
        Effect.tryPromise({
          try: () => Bun.zstdCompress(raw(frame), { level: 1 }),
          catch: () => problem("Cannot compress archive frame", "storage"),
        }).pipe(Effect.map((packed) => encoded(frame, packed))),
      { concurrency: 4 },
    );
    for (const result of results) {
      remaining -= result.packed.length;
      const first = result.ids[0];
      if (first && remaining >= 0) prepared.set(first, result);
    }
  }
  return prepared;
});
