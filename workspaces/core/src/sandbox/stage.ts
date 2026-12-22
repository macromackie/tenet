import * as fs from "node:fs";
import { dirname, join, relative } from "node:path";
import { Effect } from "effect";
import { changed, io, materializeError } from "./errors.ts";
import { remainingProbeTime } from "./process.ts";
import { matches, volatile } from "./stamps.ts";
import type { Image } from "./fingerprint.ts";

export function batches(items: Generator<void | ReturnType<typeof changed>>) {
  return Effect.gen(function* () {
    while (true) {
      yield* remainingProbeTime;
      const result = yield* Effect.try({
        try: () => {
          for (let index = 0; index < 64; index++) {
            const next = items.next();
            if (next.done) return "done";
            if (next.value) return next.value;
          }
          return;
        },
        catch: materializeError,
      });
      if (result === "done") return;
      if (result) return yield* result;
      yield* Effect.yieldNow;
    }
  });
}

function manifest(image: Image) {
  const expected = new Map<string, string>();
  for (const file of image.files) expected.set(file.path, "file");
  for (const link of image.redirects) expected.set(link.path, "link");
  for (const dir of image.directories) expected.set(dir, "directory");
  expected.delete(image.mount.path);
  return expected;
}

function kind(entry: fs.Dirent) {
  if (entry.isFile()) return "file";
  if (entry.isDirectory()) return "directory";
  if (entry.isSymbolicLink()) return "link";
  return "unsupported";
}

// Check after the copy so a write between fingerprinting and cloning cannot
// supply different executable bytes under the original installation identity.
function copied(image: Image, source: string) {
  const prior = image.stamps.get(source);
  const info = fs.lstatSync(source, { bigint: true, throwIfNoEntry: false });
  return prior && info && matches(source, prior, info, image.members);
}

function sameSource(image: Image, path: string) {
  const source = join(image.mount.target, relative(image.mount.path, path));
  return copied(image, source);
}

function validEntry(image: Image, expected: string | undefined, child: string, entry: fs.Dirent) {
  return expected === kind(entry) && (entry.isDirectory() || sameSource(image, child));
}

function* cleanClone(image: Image, tree: string): Generator<void | ReturnType<typeof changed>> {
  // A cache can appear between fingerprinting and cloning. Walk the private
  // clone in parent-first order and never descend through a copied link.
  const expected = manifest(image);
  for (const path of image.directories) {
    const dir = join(tree, path);
    if (!fs.lstatSync(dir).isDirectory()) yield changed(path);
    if (!sameSource(image, path)) yield changed(path);
    const modules = image.modules || path.split("/").includes("node_modules");
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (modules && volatile(entry.name)) {
        fs.rmSync(join(tree, child), { recursive: true });
        yield;
        continue;
      }
      if (!validEntry(image, expected.get(child), child, entry)) yield changed(child);
      expected.delete(child);
    }
    yield;
  }
  if (expected.size) yield changed(image.mount.target);
}

function* redirects(tree: string, image: Image, cloned = false) {
  for (const { path, target } of image.redirects) {
    const dest = join(tree, path);
    const normalized = relative(dirname(path), target) || ".";
    if (!cloned && !sameSource(image, path)) yield changed(path);
    if (cloned) {
      if (fs.readlinkSync(dest) === normalized) {
        yield;
        continue;
      }
      fs.unlinkSync(dest);
    }
    fs.symlinkSync(normalized, dest);
    yield;
  }
}

function* projectFiles(tree: string, image: Image) {
  for (const path of image.directories) {
    if (!sameSource(image, path)) yield changed(path);
    fs.mkdirSync(join(tree, path), { recursive: true });
    yield;
  }
  for (const { path, source } of image.files) {
    const destination = join(tree, path);
    fs.copyFileSync(
      source,
      destination,
      fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
    );
    if (!copied(image, source)) yield changed(source);
    yield;
  }
  yield* redirects(tree, image);
}

const clone = Effect.fnUntraced(function* (image: Image, tree: string) {
  const { path, target } = image.mount;
  const dest = join(tree, path);
  yield* io(() => fs.promises.mkdir(dirname(dest), { recursive: true }));
  yield* remainingProbeTime;
  const result = yield* Effect.result(
    io(() => fs.promises.copyFile(target, dest, fs.constants.COPYFILE_FICLONE_FORCE)),
  );
  if (result._tag === "Failure") {
    const { cause } = result.failure;
    if (
      cause instanceof Error &&
      "code" in cause &&
      (cause.code === "EXDEV" ||
        cause.code === "ENOTSUP" ||
        cause.code === "EISDIR" ||
        cause.code === "EINVAL")
    )
      return false;
    return yield* result.failure;
  }
  yield* batches(cleanClone(image, tree));
  yield* batches(redirects(tree, image, true));
  return true;
});

export const stageInstallation = Effect.fnUntraced(function* (
  tree: string,
  image: Image,
  tryClone = process.platform === "darwin",
) {
  yield* remainingProbeTime;
  const cloned = tryClone && (yield* clone(image, tree));
  if (!cloned) yield* batches(projectFiles(tree, image));
});
