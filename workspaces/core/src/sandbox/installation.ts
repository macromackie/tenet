import * as fs from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { Effect, Scope } from "effect";
import { changed, invalid, io, materializeError } from "./errors.ts";
import { inside, temporary } from "./links.ts";
import type { Command } from "./model.ts";

type Mount = NonNullable<Command["readOnlyLinks"]>[number];
type File = { path: string; source: string; mode: number; bytes: Buffer | undefined };
type Redirect = { path: string; target: string };
type Image = {
  projected?: boolean;
  shared?: string;
  root: string;
  mount: Mount;
  store: string | undefined;
  directories: string[];
  redirects: Redirect[];
  files: File[];
  stamps: Map<string, string>;
  hash: Bun.CryptoHasher;
};

export function stamp(path: string) {
  const info = fs.lstatSync(path, { throwIfNoEntry: false, bigint: true });
  return info ? [info.dev, info.ino, info.mode, info.size, info.ctimeNs].join("/") : "absent";
}

export function unchanged(stamps: Map<string, string>) {
  return Effect.try({
    try: () => {
      for (const [path, value] of stamps) if (stamp(path) !== value) return path;
      return;
    },
    catch: invalid,
  }).pipe(Effect.flatMap((path) => (path ? Effect.fail(changed(path)) : Effect.void)));
}

function redirect(image: Image, path: string, source: string) {
  const raw = fs.readlinkSync(source);
  const dest = resolve(dirname(source), raw);
  if (!inside(image.root, dest)) return invalid("Dependency link outside project: " + source);
  const resolved = fs.existsSync(source) ? fs.realpathSync(source) : dest;
  if (!inside(image.root, resolved)) return invalid("Dependency link outside project: " + source);
  let target = relative(image.root, dest);
  if (inside(image.mount.target, dest))
    target = join(image.mount.path, relative(image.mount.target, dest));
  image.redirects.push({ path, target });
  image.hash.update(JSON.stringify(["link", path, raw, target]));
  return;
}

function collect(image: Image, path: string, source: string) {
  const info = fs.lstatSync(source, { bigint: true });
  image.stamps.set(source, [info.dev, info.ino, info.mode, info.size, info.ctimeNs].join("/"));
  if (info.isSymbolicLink()) return redirect(image, path, source);
  if (info.isDirectory()) {
    image.directories.push(path);
    image.hash.update(JSON.stringify(["dir", path]));
    return;
  }
  if (!info.isFile()) return invalid("Unsupported dependency: " + source);
  const mode = info.mode & 0o111n ? 0o700 : 0o600;
  image.files.push({ path, mode, source, bytes: undefined });
  return;
}

function* scan(
  image: Image,
  path = image.mount.path,
  source = image.mount.target,
): Generator<void | ReturnType<typeof invalid>> {
  const count = image.directories.length;
  yield collect(image, path, source);
  if (image.directories.length === count) return;
  for (const name of fs.readdirSync(source).sort())
    yield* scan(image, join(path, name), join(source, name));
}

const copy = Effect.fnUntraced(function* (image: Image, store: string) {
  const { path, target } = image.mount;
  if (process.platform === "darwin") {
    const dest = join(store, path);
    yield* io(() => fs.promises.mkdir(dirname(dest), { recursive: true }));
    const cloned = yield* Effect.result(
      io(() => fs.promises.copyFile(target, dest, fs.constants.COPYFILE_FICLONE_FORCE)),
    );
    if (cloned._tag === "Failure") {
      const { cause } = cloned.failure;
      // The temporary volume may not support a directory clone.
      if (
        cause instanceof Error &&
        "code" in cause &&
        (cause.code === "EXDEV" || cause.code === "ENOTSUP")
      )
        return yield* batches(copyFiles(image, store));
      return yield* cloned.failure;
    }
    for (const link of image.redirects) yield* io(() => fs.promises.unlink(join(store, link.path)));
    return;
  }
  yield* batches(copyFiles(image, store));
});

function* copyFiles(image: Image, store: string) {
  const { path, target } = image.mount;
  for (const dir of image.directories) {
    fs.mkdirSync(join(store, dir), { recursive: true });
    yield;
  }
  for (const file of image.files) {
    const source = join(target, relative(path, file.path));
    fs.copyFileSync(
      source,
      join(store, file.path),
      fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
    );
    yield;
  }
}

const fingerprintFiles = Effect.fnUntraced(function* (image: Image) {
  // Keep the manifest order deterministic while overlapping reads of cold dependencies.
  for (let i = 0; i < image.files.length; i += 32) {
    const files = image.files.slice(i, i + 32);
    const buffers = yield* Effect.tryPromise({
      try: () =>
        Promise.all(
          files.map((file) =>
            fs.promises.readFile(file.source, {
              flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
            }),
          ),
        ),
      catch: materializeError,
    });
    for (const [index, bytes] of buffers.entries()) {
      const file = files[index];
      if (!file) return yield* invalid("Missing dependency metadata");
      image.hash.update(JSON.stringify(["file", file.path, file.mode, bytes.length])).update(bytes);
      if (!image.store) file.bytes = bytes;
    }
  }
});

const capture = Effect.fnUntraced(function* (image: Image) {
  yield* batches(scan(image));
  // Both operations read the same stamped source. Validate again before publication.
  yield* Effect.all(
    [fingerprintFiles(image), image.store ? copy(image, image.store) : Effect.void],
    { concurrency: 2 },
  );
});

function batches(items: Generator<void | ReturnType<typeof invalid>>) {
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

const changes = Effect.fnUntraced(function* (path: string) {
  let dirty = false;
  const mark = () => {
    dirty = true;
  };
  yield* Effect.acquireRelease(
    Effect.try({
      try: () => fs.watch(path, { recursive: true }, mark).on("error", mark),
      catch: materializeError,
    }),
    (watcher) => Effect.sync(() => watcher.close()),
  );
  return () => {
    const previous = dirty;
    dirty = false;
    return previous;
  };
});

export const freeze = Effect.fn("tenet.sandbox.fingerprint")(function* (
  root: string,
  mount: Mount,
  scope?: Scope.Scope,
) {
  const store = scope ? yield* Scope.provide(temporary(), scope) : undefined;
  const image: Image = {
    root,
    mount,
    store,
    files: [],
    directories: [],
    redirects: [],
    stamps: new Map(),
    hash: new Bun.CryptoHasher("sha256"),
  };
  yield* capture(image);
  const fingerprint = image.hash.digest("hex");
  if (store && image.redirects.every(({ target }) => inside(image.mount.path, target))) {
    yield* batches(redirects(store, image));
    image.shared = join(store, mount.path);
  }
  const dirty =
    scope && image.stamps.size > 1024
      ? yield* Scope.provide(changes(mount.target), scope).pipe(
          Effect.catch(() => Effect.succeed(undefined)),
        )
      : undefined;
  yield* unchanged(image.stamps);
  const critical = new Map(
    [...image.stamps].filter(([path]) => path === mount.target || path.includes("/.bin/")),
  );
  // Filesystem events can coalesce or report metadata activity. Confirm a change
  // against the captured inode stamps before refusing an immutable projection.
  let stale = false;
  const validate = Effect.suspend(() => {
    if (stale) return Effect.fail(changed(mount.target));
    const stamps = !dirty || dirty() ? image.stamps : critical;
    return unchanged(stamps).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          stale = true;
        }),
      ),
    );
  });
  return { image, fingerprint, validate };
});

export type Installation = Effect.Success<ReturnType<typeof freeze>>;

function* project(tree: string, image: Image) {
  if (image.shared) {
    const dest = join(tree, image.mount.path);
    fs.mkdirSync(dirname(dest), { recursive: true });
    fs.symlinkSync(image.shared, dest);
    return;
  }
  if (image.store && !image.projected) {
    const dest = join(tree, image.mount.path);
    fs.mkdirSync(dirname(dest), { recursive: true });
    fs.renameSync(join(image.store, image.mount.path), dest);
    image.projected = true;
    image.store = tree;
    yield* redirects(tree, image);
    return;
  }
  for (const path of image.directories) {
    fs.mkdirSync(join(tree, path), { recursive: true });
    yield;
  }
  for (const { path, mode, bytes } of image.files) {
    const destination = join(tree, path);
    if (bytes) fs.writeFileSync(destination, bytes, { mode, flag: "wx" });
    else if (image.store) fs.linkSync(join(image.store, path), destination);
    yield;
  }
  yield* redirects(tree, image);
}

function* redirects(tree: string, image: Image) {
  for (const { path, target } of image.redirects) {
    fs.symlinkSync(relative(dirname(path), target), join(tree, path));
    yield;
  }
}

export const install = Effect.fnUntraced(function* (tree: string, images: readonly Installation[]) {
  for (const { image } of images) yield* batches(project(tree, image));
});
