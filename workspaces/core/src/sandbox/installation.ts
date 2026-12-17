import * as fs from "node:fs";
import { dirname, join, relative } from "node:path";
import { Effect, Scope } from "effect";
import { scopedFlight } from "./cache.ts";
import { changed, io, materializeError } from "./errors.ts";

import { inside, temporary } from "./links.ts";
import { remainingProbeTime } from "./process.ts";
import { hints } from "./installation-inventory.ts";
import { validation, volatile } from "./stamps.ts";
import { fingerprint, type Image, type Mount } from "./fingerprint.ts";

function batches(items: Generator<void | ReturnType<typeof changed>>) {
  return Effect.gen(function* () {
    while (true) {
      yield* remainingProbeTime;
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
  target: string,
  modules: boolean,
  scope: Scope.Scope,
  concurrency = 4,
  binding?: string,
  defer?: Set<Effect.Effect<void, import("./errors.ts").SandboxError>>,
) {
  const image: Image = {
    root,
    mount: { path: ".", target },
    modules,
    members: new Map(),
    files: [],
    directories: [],
    redirects: [],
    stamps: new Map(),
    destinations: new Map(),
  };
  const cache = yield* hints(binding);
  const digest = yield* fingerprint(image, concurrency, cache);
  const checks = yield* validation(target, image.stamps, image.members, scope, image.destinations);
  if (cache) checks.validate = Effect.andThen(checks.validate, yield* Effect.cached(cache.save()));
  if (defer) defer.add(checks.validate);
  else yield* checks.validate;
  const storage = yield* Scope.fork(scope, "sequential");
  const stage = scopedFlight<string>(scope);
  const shared = stage(target, stageOnce(image, checks.validate).pipe(Scope.provide(storage)));
  return { image, digest, ...checks, shared, layout: layout(image) };
});

const stageOnce = Effect.fn("tenet.sandbox.installation")(function* (
  image: Image,
  validate: Effect.Success<ReturnType<typeof validation>>["validate"],
) {
  const root = yield* temporary();
  const target = image.mount.target;
  const path = relative(image.root, target);
  const copy = project(image, { path, target }).projection();
  const result = yield* Effect.exit(stageInstallation(root, copy));
  yield* validate;
  yield* result;
  return join(root, path);
});

function project(source: Image, mount: Mount) {
  const at = (path: string) => join(mount.path, path);
  const redirects = source.redirects.map(({ path, target }) => ({
    path: at(path),
    target:
      target === mount.target || inside(mount.target, target)
        ? at(relative(mount.target, target))
        : relative(source.root, target),
  }));
  function projection(): Image {
    return {
      ...source,
      mount,
      redirects,
      directories: source.directories.map(at),
      files: source.files.map((file) => ({ ...file, path: at(file.path) })),
    };
  }
  return { projection, redirects };
}

// Only the directories leading to workspace links need a command-specific view.
// A link into a workspace must resolve against that command's selected files.
function privateBranches(image: Image) {
  const root = image.mount.target;
  const branches = new Set<string>();
  const aliases = new Map<string, string[]>();
  function include(path: string) {
    for (let dir = dirname(path); !branches.has(dir); dir = dirname(dir)) branches.add(dir);
  }
  for (const { path, target } of image.redirects) {
    const resolved = image.destinations.get(join(root, path));
    if (!resolved || !inside(root, target) || !inside(root, resolved)) include(path);
    else aliases.getOrInsertComputed(relative(root, resolved), () => []).push(path);
  }
  // An alias of a private directory must also lead back to the command's view.
  for (const branch of branches) {
    for (const alias of aliases.get(branch) ?? []) include(alias);
  }
  return branches;
}

function layout(image: Image) {
  const branches = privateBranches(image);
  const shared: string[] = [];
  if (!branches.size) shared.push(".");
  else {
    for (const path of image.directories)
      if (branches.has(dirname(path)) && !branches.has(path)) shared.push(path);
    for (const { path } of image.files) if (branches.has(dirname(path))) shared.push(path);
  }
  return { branches, shared };
}

export type Scan = Effect.Success<ReturnType<typeof freeze>>;
export function rebase(scan: Scan, mount: Mount) {
  const { projection, redirects } = project(scan.image, mount);
  const { branches, shared } = scan.layout;
  const links = redirects.filter(({ path }) => branches.has(dirname(relative(mount.path, path))));
  return {
    mount,
    packageAt: (name: string) => packageAt(scan.image, name),
    projection,
    links,
    shared,
    directory: scan.shared,
    logical: [mount.path, mount.target, scan.digest, redirects],
    validate: scan.validate,
    live: scan.live,
  };
}
export type Installation = ReturnType<typeof rebase>;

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
    const modules = image.modules || path.split("/").includes("node_modules");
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

function* projectFiles(tree: string, image: Image) {
  for (const path of image.directories) {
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
    yield;
  }
  yield* redirects(tree, image);
}

function* redirects(tree: string, image: Image, cloned = false) {
  for (const { path, target } of image.redirects) {
    const dest = join(tree, path);
    const normalized = relative(dirname(path), target) || ".";
    if (cloned) {
      if (fs.readlinkSync(dest) === normalized) continue;
      fs.unlinkSync(dest);
    }
    fs.symlinkSync(normalized, dest);
    yield;
  }
}

function* attach(tree: string, image: Installation, directory: string) {
  const root = join(tree, image.mount.path);
  for (const path of image.shared) {
    const dest = join(root, path);
    fs.mkdirSync(dirname(dest), { recursive: true });
    fs.symlinkSync(join(directory, path), dest);
    yield;
  }
  for (const { path, target } of image.links) {
    const dest = join(tree, path);
    fs.mkdirSync(dirname(dest), { recursive: true });
    fs.symlinkSync(relative(dirname(path), target) || ".", dest);
    yield;
  }
}

export const install = Effect.fnUntraced(function* (tree: string, images: readonly Installation[]) {
  const directories = new Set<string>();
  for (const image of images) {
    yield* remainingProbeTime;
    yield* image.live;
    const directory = yield* image.directory;
    directories.add(directory);
    yield* batches(attach(tree, image, directory));
  }
  return [...directories];
});

// A package link to the checkout is a workspace dependency, even when its
// name was absent from the discovered workspace manifests.
function packageAt(image: Image, name: string) {
  const root = image.mount.target;
  const entry = join(root, name);
  if (!image.stamps.has(entry)) return undefined;
  const path = image.destinations.has(entry) ? image.destinations.get(entry) : entry;
  if (!path || !inside(root, path)) return false;
  const manifest = join(path, "package.json");
  return (
    image.stamps.has(manifest) && !image.destinations.has(manifest) && !image.members.has(manifest)
  );
}
