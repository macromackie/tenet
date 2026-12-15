import * as fs from "node:fs";
import { dirname, join, relative } from "node:path";
import { Effect, Scope } from "effect";
import { changed, io, materializeError } from "./errors.ts";
import { singleFlight } from "./cache.ts";
import { inside, temporary } from "./links.ts";
import { unchanged, validation, volatile } from "./stamps.ts";
import { fingerprint, type Image, type Mount } from "./fingerprint.ts";

function batches(items: Generator<void | ReturnType<typeof changed>>) {
  return Effect.gen(function* () {
    while (true) {
      const result = yield* Effect.try({
        try: () => {
          for (let index = 0; index < 512; index++) {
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

export const freeze = Effect.fn("tenet.sandbox.fingerprint")(function* (
  root: string,
  mount: Mount,
  scope?: Scope.Scope,
  concurrency = 4,
) {
  const image: Image = {
    root,
    mount,
    members: new Map(),
    files: [],
    directories: [],
    redirects: [],
    stamps: new Map(),
    destinations: new Map(),
  };
  const digest = yield* fingerprint(image, concurrency);
  const checks = yield* validation(
    mount.target,
    image.stamps,
    image.members,
    scope,
    image.destinations,
  );
  return { image, fingerprint: digest, ...checks, project: projection(image, scope) };
});

export type Installation = Effect.Success<ReturnType<typeof freeze>>;

function manifest(image: Image) {
  const expected = new Map<string, string>();
  for (const file of image.files) expected.set(file.path, "file");
  for (const link of image.redirects) expected.set(link.path, "link");
  for (const dir of image.directories) expected.set(dir, "directory");
  expected.delete(image.mount.path);
  return expected;
}

function* cleanClone(image: Image, tree: string): Generator<void | ReturnType<typeof changed>> {
  // A cache can appear between fingerprinting and cloning. Walk the private
  // clone in parent-first order and never descend through a copied link.
  const expected = manifest(image);
  for (const path of image.directories) {
    const dir = join(tree, path);
    if (!fs.lstatSync(dir).isDirectory()) yield changed(path);
    const modules = path.split("/").includes("node_modules");
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (modules && volatile(entry.name)) {
        fs.rmSync(join(tree, child), { recursive: true });
        continue;
      }
      if (expected.get(child) !== kind(entry)) yield changed(child);
      expected.delete(child);
    }
    yield;
  }
  if (expected.size) yield changed(image.mount.target);
}

function kind(entry: fs.Dirent) {
  if (entry.isFile()) return "file";
  if (entry.isDirectory()) return "directory";
  if (entry.isSymbolicLink()) return "link";
  return "unsupported";
}

const clone = Effect.fnUntraced(function* (image: Image, tree: string) {
  const { path, target } = image.mount;
  const dest = join(tree, path);
  yield* io(() => fs.promises.mkdir(dirname(dest), { recursive: true }));
  const result = yield* Effect.result(
    io(() => fs.promises.copyFile(target, dest, fs.constants.COPYFILE_FICLONE_FORCE)),
  );
  if (result._tag === "Failure") {
    const { cause } = result.failure;
    if (
      cause instanceof Error &&
      "code" in cause &&
      (cause.code === "EXDEV" || cause.code === "ENOTSUP" || cause.code === "EISDIR")
    )
      return false;
    return yield* result.failure;
  }
  yield* batches(cleanClone(image, tree));
  yield* batches(redirects(tree, image, true));
  return true;
});

const stage = Effect.fnUntraced(function* (tree: string, image: Image, scope?: Scope.Scope) {
  const share =
    scope &&
    process.platform === "darwin" &&
    image.redirects.every(({ target }) => inside(image.mount.path, target));
  const store = share ? yield* Scope.provide(temporary(), scope) : tree;
  const cloned = process.platform === "darwin" && (yield* clone(image, store));
  if (!cloned) yield* batches(projectFiles(tree, image));
  // The bytes copied on a miss must still match the original fingerprint,
  // even when a watch notification hasn't reached the event loop yet.
  yield* unchanged(image.stamps, image.members, image.destinations);
  if (cloned && share) image.shared = join(store, image.mount.path);
  return tree;
});

function projection(image: Image, scope?: Scope.Scope) {
  const first = singleFlight<string>();
  return Effect.fnUntraced(function* (tree: string) {
    const build = stage(tree, image, scope);
    const source = scope ? yield* first("projection", build) : yield* build;
    const shared = image.shared;
    if (shared) {
      const dest = join(tree, image.mount.path);
      yield* io(() => fs.promises.mkdir(dirname(dest), { recursive: true }));
      yield* io(() => fs.promises.symlink(shared, dest));
    } else if (source !== tree) yield* batches(projectFiles(tree, image, source));
  });
}

function* projectFiles(tree: string, image: Image, staged?: string) {
  for (const path of image.directories) {
    fs.mkdirSync(join(tree, path), { recursive: true });
    yield;
  }
  for (const { path, source } of image.files) {
    const destination = join(tree, path);
    if (staged) fs.linkSync(join(staged, path), destination);
    else
      fs.copyFileSync(
        source,
        destination,
        fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
      );
    yield;
  }
  yield* redirects(tree, image);
}

function* redirects(tree: string, image: Image, cloned = false) {
  for (const { path, target } of image.redirects) {
    const dest = join(tree, path);
    const normalized = relative(dirname(path), target);
    if (cloned) {
      if (fs.readlinkSync(dest) === normalized) continue;
      fs.unlinkSync(dest);
    }
    fs.symlinkSync(normalized, dest);
    yield;
  }
}

export const install = Effect.fnUntraced(function* (tree: string, images: readonly Installation[]) {
  for (const image of images) yield* image.project(tree);
});
