import * as fs from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Context, Effect, type Latch, Schema } from "effect";
import { invalid, materializeError } from "./errors.ts";
import { inside, type Stamp } from "./dependency.ts";
import { format, partition, scan, type Input, type Part } from "./fingerprint-tree.ts";
import type { Reply, Request } from "./fingerprint-worker.ts";
import type { hints } from "./installation-inventory.ts";
import type { Command } from "./model.ts";

export type Mount = NonNullable<Command["readOnlyLinks"]>[number];
type File = { path: string; source: string; mode: number; size: number };
type Redirect = { path: string; target: string };
export type Image = {
  modules: boolean;
  root: string;
  mount: Mount;
  members: Map<string, string>;
  directories: string[];
  redirects: Redirect[];
  destinations: Map<string, string | null>;
  files: File[];
  stamps: Map<string, Stamp>;
};
type Cache = Effect.Success<ReturnType<typeof hints>>;

export const WorkersStarted = Context.Reference<Latch.Latch | undefined>(
  "tenet/sandbox/WorkersStarted",
  {
    defaultValue: () => undefined,
  },
);

function launch() {
  const worker = Bun.embeddedFiles.length
    ? new Worker("./src/sandbox/fingerprint-worker.ts")
    : new Worker(new URL("./fingerprint-worker.ts", import.meta.url));
  const result = Promise.withResolvers<Reply>();
  const closed = Promise.withResolvers<void>();
  worker.onmessage = ({ data }: MessageEvent<Reply>) => result.resolve(data);
  worker.onerror = (event) => result.resolve({ failure: event.message });
  worker.onmessageerror = () => result.resolve({ failure: "Invalid fingerprint response" });
  worker.addEventListener("close", () => {
    result.resolve({ failure: "Fingerprint worker closed" });
    closed.resolve();
  });
  let pending: Request | undefined;
  function start(request: Request) {
    worker.postMessage(request);
    pending = request;
    return result.promise;
  }
  async function stop() {
    // Every worker checks this flag before starting its next batch of file reads.
    if (pending) {
      Atomics.store(pending.cursor, 1, 1);
      await result.promise;
    }
    worker.terminate();
    await closed.promise;
  }
  return { start, stop };
}

const acquire = Effect.acquireRelease(
  Effect.try({ try: launch, catch: materializeError }).pipe(Effect.orElseSucceed(() => null)),
  (lane) => (lane ? Effect.promise(lane.stop) : Effect.void),
);

const parallel = Effect.fnUntraced(function* (input: Input, paths: string[], count: number) {
  const pool = yield* Effect.forEach(Array.from({ length: count }), () => acquire);
  const workers = pool.filter((lane) => lane !== null);
  if (!workers.length) return;
  const cursor = new Int32Array(new SharedArrayBuffer(8));
  cursor[0] = paths.length;
  const request: Request = { input, paths, cursor };
  const parts: Part[] = [];
  const pending = yield* Effect.try({
    try: () => workers.map((lane) => lane.start(request)),
    catch: materializeError,
  }).pipe(Effect.withSpan("tenet.sandbox.workerLaunch"));
  const started = yield* WorkersStarted;
  if (started) yield* started.open;
  let workerStartMs = Infinity,
    workerEndMs = 0,
    longestWorkerMs = 0;
  for (const task of pending) {
    const reply = yield* Effect.promise(() => task);
    if ("invalid" in reply) return yield* invalid(reply.invalid);
    if ("failure" in reply) return yield* materializeError(reply.failure);
    if (!reply.results.length) continue;
    workerStartMs = Math.min(workerStartMs, reply.startedMs);
    workerEndMs = Math.max(workerEndMs, reply.endedMs);
    longestWorkerMs = Math.max(longestWorkerMs, reply.elapsedMs);
    for (const [index, part] of reply.results) parts[index] = part;
  }
  yield* Effect.annotateCurrentSpan({
    workers: workers.length,
    workerStartMs,
    workerEndMs,
    longestWorkerMs,
  });
  return parts;
}, Effect.scoped);

function unpack(stamps: Part["stamps"], offset: number) {
  const dev = stamps[offset],
    ino = stamps[offset + 1],
    mode = stamps[offset + 2];
  const size = stamps[offset + 3],
    ctimeNs = stamps[offset + 4];
  const mtimeNs = stamps[offset + 5],
    birthtimeNs = stamps[offset + 6];
  if (
    dev === undefined ||
    ino === undefined ||
    mode === undefined ||
    size === undefined ||
    ctimeNs === undefined ||
    mtimeNs === undefined ||
    birthtimeNs === undefined
  )
    return;
  return { dev, ino, mode, size, ctimeNs, mtimeNs, birthtimeNs };
}

function append(image: Image, part: Part) {
  let directory = 0,
    redirect = 0,
    bytes = 0;
  for (const [index, path] of part.paths.entries()) {
    const source = join(image.mount.target, path);
    const info = unpack(part.stamps, index * 7);
    if (!info) return invalid("Missing installation stamp");
    image.stamps.set(source, info);
    const mode = Number(info.mode);
    switch (mode & fs.constants.S_IFMT) {
      case fs.constants.S_IFDIR: {
        image.directories.push(path);
        const names = part.members[directory++];
        if (names === undefined) return invalid("Missing directory members");
        if (names !== null) image.members.set(source, names);
        break;
      }
      case fs.constants.S_IFLNK: {
        const link = part.links[redirect++];
        if (!link) return invalid("Missing link destination");
        image.redirects.push({ path, target: link.target });
        image.destinations.set(source, link.resolved);
        break;
      }
      case fs.constants.S_IFREG: {
        const size = Number(info.size);
        image.files.push({ path, source, mode: mode & 0o777, size });
        bytes += size;
        break;
      }
      default:
        return invalid("Unsupported dependency: " + source);
    }
  }
  return bytes;
}

const inline = Effect.fnUntraced(function* (input: Input, path: string) {
  const part = yield* Effect.uninterruptible(
    Effect.tryPromise({ try: () => scan(input, path), catch: materializeError }),
  );
  if (typeof part === "string") return yield* invalid(part);
  return part;
});

function remember(part: Part, cache: Cache) {
  let reused = 0;
  if (!cache) return reused;
  for (const { key, digest } of part.shards) {
    if (!key) continue;
    if (cache.prior.has(key)) reused++;
    cache.current.set(key, digest);
  }
  return reused;
}

const subtrees = Effect.fnUntraced(function* (input: Input, count: number) {
  const plan = yield* Effect.try({ try: () => partition(input), catch: materializeError });
  const paths = plan.filter((part) => typeof part === "string");
  const started = yield* WorkersStarted;
  const waiting = started && !started.isOpen();
  if (!input.modules || !paths.length || (paths.length < 16 && !waiting))
    return { plan, parts: undefined };
  const workers = paths.length < 16 ? 1 : Math.min(4, count, availableParallelism());
  return { plan, parts: yield* parallel(input, paths, workers) };
});

const lanes = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8 }));

export const fingerprint = Effect.fnUntraced(function* (
  image: Image,
  concurrency: number,
  cache?: Cache,
) {
  const count = yield* Schema.decodeUnknownEffect(lanes)(concurrency).pipe(
    Effect.mapError(invalid),
  );
  const { root, mount, modules } = image;
  const target = yield* Effect.try({
    try: () => fs.realpathSync.native(mount.target),
    catch: invalid,
  });
  if (target !== mount.target || !inside(root, target))
    return yield* invalid("Invalid dependency root");
  const input = { root, target, modules, prior: cache?.prior };
  const { plan, parts } = yield* subtrees(input, count);
  // The queue is shared. Only the sorted traversal defines image and digest order.
  const hash = new Bun.CryptoHasher("sha256").update(format);
  let index = 0,
    bytes = 0,
    shards = 0,
    reused = 0;
  for (const entry of plan) {
    let part: Part | undefined;
    if (typeof entry !== "string") part = entry;
    else if (parts) part = parts[index++];
    else part = yield* inline(input, entry);
    if (!part) return yield* invalid("Missing fingerprint subtree");
    const size = append(image, part);
    if (typeof size !== "number") return yield* size;
    bytes += size;
    hash.update(part.digest);
    shards += part.shards.length;
    reused += remember(part, cache);
  }
  yield* Effect.annotateCurrentSpan({
    reused,
    files: image.files.length,
    bytes,
    shards,
    concurrency,
  });
  return hash.digest("hex");
});
