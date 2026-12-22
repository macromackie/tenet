import { lstatSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { Effect, Schema, type Scope } from "effect";
import { FilePath } from "../snapshot/index.ts";
import { changed, invalid } from "./errors.ts";
import { scopedFlight } from "./cache.ts";
import { inside } from "./links.ts";
import { WorkersStarted } from "./fingerprint.ts";
import { hash } from "./identity.ts";
import { freeze, rebase, type Installation, type Scan } from "./installation.ts";
import { mountPaths } from "./manifest.ts";
import { type Metadata } from "./metadata.ts";
import type { Command } from "./model.ts";
import { inventory } from "./installation-inventory.ts";
import { destination, unchanged } from "./stamps.ts";
import { InventoryChecks, FrozenExecution, type Checks } from "./validation-batch.ts";
export { batchInstallations } from "./validation-batch.ts";

export function pool(scope: Scope.Scope) {
  return {
    scope,
    scans: scopedFlight<Scan>(scope),
    images: new Map<string, Installation>(),
    roots: new Map<string, string>(),
    observations: new Map<string, string>(),
    poisoned: new Set<string>(),
  };
}
type Pool = ReturnType<typeof pool>;
type Observations = { stamps: Map<string, string>; destinations: Map<string, string | null> };
const directory = Effect.fnUntraced(function* (path: string, cache: Pool) {
  if (cache.poisoned.has(path)) return yield* changed(path);
  if (!isAbsolute(path)) return yield* invalid("Expected absolute path");
  const dir = yield* Effect.try({
    try: () => {
      const real = realpathSync.native(path);
      const info = statSync(real, { bigint: true });
      return {
        real,
        identity: [real, info.dev, info.ino, info.mode].join("/"),
        valid: info.isDirectory(),
      };
    },
    catch: (cause) => {
      cache.poisoned.add(path);
      return invalid(cause);
    },
  });
  if (!dir.valid) return yield* invalid("Expected directory");
  for (const name of [path, dir.real]) {
    if (cache.roots.getOrInsert(name, dir.identity) !== dir.identity) cache.poisoned.add(name);
    if (cache.poisoned.has(name)) return yield* changed(name);
  }
  return dir.real;
});

export const normalizeRoot = Effect.fnUntraced(function* (cmd: Command, cache: Pool) {
  const path = cmd.projectRoot;
  if (path === undefined) {
    if (cmd.readOnlyLinks?.length) return yield* invalid("Dependency links require a project root");
    return cmd;
  }
  return { ...cmd, projectRoot: yield* directory(path, cache) };
});

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

const canonical = Effect.fnUntraced(function* (
  cmd: Command,
  root: string,
  links: NonNullable<Command["readOnlyLinks"]>,
  cache: Pool,
  observed: Observations,
) {
  const reserve = mountPaths(cmd);
  const unique = new Map<string, string>();
  for (const item of links) {
    const path = yield* Schema.decodeUnknownEffect(FilePath)(item.path).pipe(
      Effect.mapError(invalid),
    );
    const target = yield* directory(item.target, cache);
    const rel = relative(root, target);
    if (!inside(root, target) || rel.split("/").some((s) => /^\.(git|tenet)$/iu.test(s)))
      return yield* invalid("Dependency outside project root");
    observed.destinations.set(item.target, target);
    if (unique.get(path) === target) continue;
    if (!reserve(path)) return yield* invalid("Overlapping dependency path");
    unique.set(path, target);
  }
  return [...unique].sort(([a, x], [b, y]) => compare(a, b) || compare(x, y));
});

function nodeModules(root: string, target: string, path: string) {
  return (
    relative(root, target).split("/").includes("node_modules") ||
    path.split("/").includes("node_modules")
  );
}
// Prefer the central package store over small workspace link directories.
// Only prewarm changes order. Invocation identities always use canonical mount order.
function scanOrder(mapped: [string, string][]) {
  const sizes = new Map<string, number>();
  for (const [, target] of mapped) {
    const store = lstatSync(join(target, ".bun"), { throwIfNoEntry: false });
    const size = store?.isDirectory() ? store.size : 0;
    sizes.set(target, size + lstatSync(target).size);
  }
  return mapped.toSorted(([, a], [, b]) => (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0));
}

const scanTargets = Effect.fnUntraced(function* (mapped: [string, string][]) {
  if (!(yield* WorkersStarted)) return mapped;
  return yield* Effect.try({ try: () => scanOrder(mapped), catch: invalid });
});

export const mounts = Effect.fnUntraced(function* (
  cmd: Command,
  original: string | undefined,
  data: Metadata,
  cache: Pool,
  auto: boolean,
) {
  const root = cmd.projectRoot;
  const images: Installation[] = [];
  const observed: Observations = { stamps: new Map(), destinations: new Map() };
  if (!root || !original) return { images, ...observed };
  observed.destinations.set(original, root);
  const links = [...(cmd.readOnlyLinks ?? [])];
  const batch = yield* InventoryChecks;
  const discover = batch?.discover ?? inventory();
  if (auto)
    links.push(
      ...(yield* Effect.try({
        try: () => discover(cmd.cwd, data, root, observed.stamps),
        catch: invalid,
      })),
    );
  yield* remember(cache, observed.stamps);
  const mapped = yield* canonical(cmd, root, links, cache, observed);

  for (const [path, target] of yield* scanTargets(mapped)) {
    const modules = nodeModules(root, target, path);
    const key = hash([
      "scan/4",
      root,
      target,
      cache.roots.get(target),
      modules ? "node-volatile/1" : "nested/1",
    ]);
    const scan = yield* cache.scans(
      key,
      freeze(root, target, modules, cache.scope, 4, key, batch?.inventory),
    );
    images.push(cache.images.getOrInsertComputed(key + path, () => rebase(scan, { path, target })));
  }
  return { images, ...observed };
});

const remember = Effect.fnUntraced(function* (cache: Pool, stamps: Map<string, string>) {
  for (const [path, value] of stamps) {
    if (cache.observations.getOrInsert(path, value) !== value) cache.poisoned.add(path);
    if (cache.poisoned.has(path)) return yield* changed(path);
  }
});
// Rebased mounts of the same frozen scan share the physical validator.
const validateImages = Effect.fnUntraced(function* (images: Installation[]) {
  const batch = yield* InventoryChecks;
  const frozen = yield* FrozenExecution;
  for (const image of images) {
    yield* image.live;
    if (batch) batch.inventory.add(image.validate);
    else yield* frozen ? image.current : image.validate;
  }
});

const collect = Effect.fnUntraced(function* (
  batch: Checks,
  cache: Pool,
  { stamps, destinations }: Observations,
  resolutions: Readonly<Record<string, string | null>>,
  images: Installation[],
) {
  for (const [path, value] of stamps) batch.stamps.set(path, value);
  for (const [path, resolved] of destinations) {
    if (batch.directories.has(path)) continue;
    const verify = directory(path, cache).pipe(
      Effect.filterOrFail(
        (v) => v === resolved,
        () => changed(path),
      ),
      Effect.asVoid,
    );
    batch.directories.set(path, verify);
  }
  for (const [path, resolved] of Object.entries(resolutions)) {
    if (batch.resolutions.getOrInsert(path, resolved) !== resolved) return yield* changed(path);
  }
  for (const image of images) batch.inventory.add(image.validate);
});

export const validationFor = Effect.fnUntraced(function* (
  cache: Pool,
  observed: Observations,
  images: Installation[],
  resolutions: Readonly<Record<string, string | null>> = {},
) {
  const { stamps, destinations } = observed;
  const batch = yield* InventoryChecks;
  yield* remember(cache, stamps);
  let stale = false;
  const check = Effect.fnUntraced(
    function* (scope: "bindings" | "all") {
      if (stale) return yield* changed("toolchain");
      for (const path of stamps.keys()) if (cache.poisoned.has(path)) return yield* changed(path);
      for (const [path, resolved] of destinations) {
        if (!resolved || (yield* directory(path, cache)) !== resolved) return yield* changed(path);
      }
      yield* checkTools(cache, resolutions);
      yield* unchanged(stamps).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (error._tag === "ChangedIdentityError") cache.poisoned.add(error.path);
          }),
        ),
      );
      if (scope === "bindings") {
        for (const image of images) yield* image.live;
      } else yield* validateImages(images);
    },
    Effect.withSpan("tenet.sandbox.bindings"),
    Effect.tapError(() =>
      Effect.sync(() => {
        stale = true;
      }),
    ),
  );
  if (batch) yield* collect(batch, cache, observed, resolutions, images);
  else yield* check("all");
  return {
    validate: () => check("all"),
    validateBindings: () => check("bindings"),
  };
});

const checkTools = Effect.fnUntraced(function* (
  cache: Pool,
  resolutions: Readonly<Record<string, string | null>>,
) {
  for (const [path, entry] of Object.entries(resolutions)) {
    if ((yield* Effect.try({ try: () => destination(path), catch: invalid })) !== entry)
      cache.poisoned.add(path);
    if (cache.poisoned.has(path)) return yield* changed(path);
  }
});
