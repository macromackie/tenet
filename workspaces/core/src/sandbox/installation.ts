import * as fs from "node:fs";
import { dirname, join, relative } from "node:path";
import { Effect, Scope } from "effect";
import { hash } from "./identity.ts";
import { scopedFlight } from "./cache.ts";
import { inside, temporary } from "./links.ts";
import { remainingProbeTime } from "./process.ts";
import { hints } from "./installation-inventory.ts";
import { validation } from "./stamps.ts";
import { fingerprint, type Image, type Mount } from "./fingerprint.ts";
import { batches, stageInstallation } from "./stage.ts";
export { stageInstallation } from "./stage.ts";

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
  const cache = yield* hints(binding ? { physical: binding } : undefined);
  const digest = yield* fingerprint(image, concurrency, cache);
  const checks = yield* validation(target, image.stamps, image.members, scope, image.destinations);
  if (cache) checks.validate = Effect.andThen(checks.validate, yield* Effect.cached(cache.save()));
  if (defer) defer.add(checks.validate);
  else yield* checks.validate;
  const storage = yield* Scope.fork(scope, "sequential");
  const stage = scopedFlight<string>(scope);
  const shared = stage(target, stageOnce(image, checks).pipe(Scope.provide(storage)));
  return { image, digest, ...checks, shared, layout: layout(image) };
});

const stageOnce = Effect.fn("tenet.sandbox.installation")(function* (
  image: Image,
  checks: Effect.Success<ReturnType<typeof validation>>,
) {
  const root = yield* temporary();
  const target = image.mount.target;
  const path = relative(image.root, target);
  const copy = project(image, { path, target }).projection();
  yield* stageInstallation(root, copy).pipe(
    Effect.tapError((error) =>
      error._tag === "ChangedIdentityError" ? checks.poison : Effect.void,
    ),
  );
  yield* checks.current;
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
    logical: hash([mount.path, mount.target, scan.digest, redirects]),
    validate: scan.validate,
    current: scan.current,
    live: scan.live,
  };
}
export type Installation = ReturnType<typeof rebase>;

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

export const stageImages = Effect.fnUntraced(function* (images: readonly Installation[]) {
  return yield* Effect.forEach(
    images,
    Effect.fnUntraced(function* (image: Installation) {
      yield* remainingProbeTime;
      yield* image.live;
      return { image, directory: yield* image.directory };
    }),
    { concurrency: 4 },
  );
});

export const install = Effect.fnUntraced(function* (
  tree: string,
  staged: Effect.Success<ReturnType<typeof stageImages>>,
) {
  const directories = new Set<string>();
  for (const { image, directory } of staged) {
    yield* remainingProbeTime;
    yield* image.live;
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
