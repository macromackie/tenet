import { realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { Context, Effect, Schema, type Scope } from "effect";
import { FilePath } from "../snapshot/index.ts";
import { changed, invalid } from "./errors.ts";
import { scopedFlight } from "./cache.ts";
import { inside } from "./links.ts";
import { hash } from "./identity.ts";
import { freeze, rebase, type Installation, type Scan } from "./installation.ts";
import { mountPaths } from "./manifest.ts";
import { ancestors, type Metadata } from "./metadata.ts";
import type { Command } from "./model.ts";
import { destination, installationStamp, stamp, unchanged } from "./stamps.ts";

type PhysicalCheck = Installation["validate"];
type Checks = {
  inventory: Set<PhysicalCheck>;
  receipts: Map<PhysicalCheck, PhysicalCheck>;
};
const InventoryChecks = Context.Reference<Checks | undefined>("tenet/sandbox/InventoryChecks", {
  defaultValue: () => undefined,
});

// One inventory can prepare dozens of commands against the same installation.
// Validate each physical tree once before returning any of their identities.
export function batchInstallations<A, E, R>(inventory: Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const checks: Checks = { inventory: new Set(), receipts: new Map() };
    const result = yield* Effect.provideService(inventory, InventoryChecks, checks);
    for (const validate of checks.inventory) yield* validate;
    return result;
  });
}

export function pool(scope: Scope.Scope) {
  return {
    scope,
    scans: scopedFlight<Scan>(scope),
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
  const key = cache.roots.getOrInsert(path, dir.identity);
  if (key !== dir.identity) cache.poisoned.add(path);
  if (cache.poisoned.has(path)) return yield* changed(path);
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

function discover(cmd: Command, data: Metadata, root: string, observed: Observations) {
  const dirs = new Set(ancestors(cmd.cwd));
  for (const [path] of data.hashes)
    if (/(?:package\.json|pnpm-workspace\.yaml|bun\.lock|pnpm-lock\.yaml)$/u.test(path))
      dirs.add(dirname(path));
  const links = [];
  for (const dir of dirs) {
    const path = join(dir, "node_modules"),
      target = join(root, path);
    const status = installationStamp(target);
    if (status !== "absent") links.push({ path, target });
    observed.stamps.set(target, status);
    for (const name of ["bun.lock", "pnpm-lock.yaml", "package.json", "pnpm-workspace.yaml"]) {
      const file = join(root, dir, name);
      observed.stamps.set(file, stamp(file));
    }
  }
  return links;
}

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
  if (auto)
    links.push(
      ...(yield* Effect.try({ try: () => discover(cmd, data, root, observed), catch: invalid })),
    );
  yield* remember(cache, observed.stamps);
  for (const [path, target] of yield* canonical(cmd, root, links, cache, observed)) {
    const modules =
      relative(root, target).split("/").includes("node_modules") ||
      path.split("/").includes("node_modules");
    const key = hash(["scan/3", root, target, modules ? "node-volatile/1" : "nested/1"]);
    const scan = yield* cache.scans(key, freeze(root, target, modules, cache.scope));
    images.push(rebase(scan, { path, target }));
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
const validateReceipt = Effect.fnUntraced(function* (images: Installation[]) {
  const batch = yield* InventoryChecks;
  for (const image of images) {
    yield* image.live;
    if (!batch) yield* image.validate;
    else {
      const cached = batch.receipts.get(image.validate) ?? (yield* Effect.cached(image.validate));
      yield* batch.receipts.getOrInsert(image.validate, cached);
    }
  }
});

export const validationFor = Effect.fnUntraced(function* (
  cache: Pool,
  observed: Observations,
  images: Installation[],
  resolutions: Readonly<Record<string, string | null>> = {},
) {
  const { stamps, destinations } = observed;
  yield* remember(cache, stamps);
  let stale = false;
  const check = Effect.fnUntraced(
    function* (scope: "bindings" | "all" | "receipt") {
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
      if (scope === "receipt") return yield* validateReceipt(images);
      for (const image of images) yield* scope === "all" ? image.validate : image.live;
    },
    Effect.withSpan("tenet.sandbox.bindings"),
    Effect.tapError(() =>
      Effect.sync(() => {
        stale = true;
      }),
    ),
  );
  const batch = yield* InventoryChecks;
  if (batch) {
    yield* check("bindings");
    for (const image of images) batch.inventory.add(image.validate);
  } else yield* check("all");
  return {
    validateReceipt: () => check("receipt"),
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
