import * as fs from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { Effect, Schema } from "effect";
import { invalid, io, materializeError } from "./errors.ts";
import { inside } from "./links.ts";
import type { Command } from "./model.ts";
import { dependencyNames, destination, signature } from "./stamps.ts";

export type Mount = NonNullable<Command["readOnlyLinks"]>[number];
type File = { path: string; source: string; mode: number; size: number };
type Redirect = { path: string; target: string };
export type Image = {
  shared?: string;
  root: string;
  mount: Mount;
  members: Map<string, string>;
  directories: string[];
  redirects: Redirect[];
  destinations: Map<string, string | null>;
  files: File[];
  stamps: Map<string, string>;
};

function frame(hash: Bun.CryptoHasher, fields: readonly (string | number | null)[]) {
  const header = JSON.stringify(fields);
  hash.update(String(Buffer.byteLength(header)) + ":").update(header);
}

function redirect(image: Image, path: string, source: string, hash: Bun.CryptoHasher) {
  const bytes = fs.readlinkSync(source, { encoding: "buffer" });
  const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const dest = resolve(dirname(source), raw);
  if (!inside(image.root, dest)) return invalid("Dependency link outside project: " + source);
  const resolved = destination(source);
  if (resolved !== null && !inside(image.root, resolved))
    return invalid("Dependency link outside project: " + source);
  let target = relative(image.root, dest);
  if (inside(image.mount.target, dest))
    target = join(image.mount.path, relative(image.mount.target, dest));
  image.redirects.push({ path, target });
  image.destinations.set(source, resolved);
  frame(hash, [
    "link",
    path,
    raw,
    target,
    resolved === null ? null : relative(image.root, resolved),
  ]);
  return;
}

function* scan(
  image: Image,
  hash: Bun.CryptoHasher,
  path = image.mount.path,
  source = image.mount.target,
): Generator<void | ReturnType<typeof invalid>> {
  const info = fs.lstatSync(source, { bigint: true });
  image.stamps.set(source, signature(info));
  if (info.isSymbolicLink()) {
    yield redirect(image, path, source, hash);
  } else if (info.isDirectory()) {
    image.directories.push(path);
    frame(hash, ["dir", path, Number(info.mode & 0o777n)]);
    const modules = path.split("/").includes("node_modules");
    const names = modules ? dependencyNames(source) : fs.readdirSync(source).sort();
    if (modules) image.members.set(source, JSON.stringify(names));
    yield;
    for (const name of names) yield* scan(image, hash, join(path, name), join(source, name));
  } else if (info.isFile()) {
    image.files.push({ path, mode: Number(info.mode & 0o777n), source, size: Number(info.size) });
    yield;
  } else yield invalid("Unsupported dependency: " + source);
}

const shard = Effect.fnUntraced(function* (files: readonly File[]) {
  const flag = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
  // Drain every pending read before returning a failure or releasing the fiber.
  const buffers = yield* io(() =>
    Promise.allSettled(files.map(({ source }) => fs.promises.readFile(source, { flag }))),
  );
  const hash = new Bun.CryptoHasher("sha256").update("tenet.files/2");
  for (const [index, result] of buffers.entries()) {
    if (result.status === "rejected") return yield* materializeError(result.reason);
    const file = files[index];
    if (!file || result.value.length !== file.size)
      return yield* invalid("Dependency size changed");
    frame(hash, ["file", file.path, file.mode, file.size]);
    hash.update(result.value);
  }
  return hash.digest("hex");
});

// Each lane advances the sorted walk synchronously up to the next shard.
// Completion order never changes shard boundaries or the order of reduction.
function partition(image: Image, hash: Bun.CryptoHasher) {
  const walk = scan(image, hash);
  let index = 0;
  return Effect.try({
    try: () => {
      const start = image.files.length;
      let bytes = 0;
      for (let i = 0; i < 512; i++) {
        const count = image.files.length;
        const next = walk.next();
        if (next.done) {
          if (count === start) return;
          break;
        }
        if (next.value) return next.value;
        bytes += image.files[count]?.size ?? 0;
        if (image.files.length - start >= 32 || bytes >= 4 * 1024 * 1024) break;
      }
      return { index: index++, files: image.files.slice(start) };
    },
    catch: materializeError,
  });
}

const lanes = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8 }));

export const fingerprint = Effect.fnUntraced(function* (image: Image, concurrency: number) {
  const count = yield* Schema.decodeUnknownEffect(lanes)(concurrency).pipe(
    Effect.mapError(invalid),
  );
  const { root, mount } = image;
  const target = yield* Effect.try({
    try: () => fs.realpathSync.native(mount.target),
    catch: invalid,
  });
  if (target !== mount.target || !inside(root, target))
    return yield* invalid("Invalid dependency root");
  const hash = new Bun.CryptoHasher("sha256").update("tenet.installation/2");
  const next = partition(image, hash);
  const children: string[] = [];
  const consume = Effect.gen(function* () {
    while (true) {
      const part = yield* next;
      if (!part) return;
      if (!("files" in part)) return yield* part;
      if (!part.files.length) yield* Effect.yieldNow;
      children[part.index] = yield* shard(part.files);
    }
  });
  yield* Effect.forEach(Array.from({ length: count }), () => consume, {
    concurrency: count,
    discard: true,
  });
  for (const [index, child] of children.entries()) frame(hash, ["shard", index, child]);
  yield* Effect.annotateCurrentSpan({
    files: image.files.length,
    bytes: image.files.reduce((n, file) => n + file.size, 0),
    shards: children.length,
    concurrency,
  });
  return hash.digest("hex");
});
