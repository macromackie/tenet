import * as fs from "node:fs";
import { basename } from "node:path";
import { Effect, Scope } from "effect";
import { singleFlight } from "./cache.ts";
import { changed, invalid } from "./errors.ts";

type Stamps = Map<string, string>;

export function signature(info: fs.BigIntStats) {
  return [info.dev, info.ino, info.mode, info.size, info.ctimeNs].join("/");
}

export function stamp(path: string) {
  const info = fs.lstatSync(path, { throwIfNoEntry: false, bigint: true });
  return info ? signature(info) : "absent";
}

const caches = new Set([
  ".vite",
  ".vite-temp",
  ".cache",
  ".turbo",
  ".vitest",
  ".parcel-cache",
  ".eslintcache",
]);

export function volatile(name: string) {
  return caches.has(name) || name.endsWith(".tsbuildinfo");
}

export function dependencyNames(source: string) {
  return fs
    .readdirSync(source)
    .filter((name) => !volatile(name))
    .sort();
}

// A workspace with no local packages may acquire its first node_modules
// directory when the test runner creates a cache.
export function installationStamp(path: string) {
  const info = fs.lstatSync(path, { throwIfNoEntry: false, bigint: true });
  if (!info) return "absent";
  if (!info.isDirectory()) return signature(info);
  return dependencyNames(path).length ? "installed" : "absent";
}

function sameDirectory(path: string, previous: string, current: string, members?: Stamps) {
  const expected = members?.get(path);
  if (!expected) return false;
  // Cache creation changes directory size and ctime. Keep device, inode, mode and membership.
  const identity = (stamp: string) => stamp.split("/", 3).join("/");
  return (
    identity(previous) === identity(current) && JSON.stringify(dependencyNames(path)) === expected
  );
}

export function destination(path: string) {
  return fs.statSync(path, { throwIfNoEntry: false }) ? fs.realpathSync.native(path) : null;
}

type Destinations = Map<string, string | null>;

export function unchanged(stamps: Stamps, members?: Stamps, destinations?: Destinations) {
  return Effect.try({
    try: () => {
      for (const [path, value] of stamps) {
        const modules = value === "absent" && basename(path) === "node_modules";
        const current = modules ? installationStamp(path) : stamp(path);
        if (current !== value && !sameDirectory(path, value, current, members)) return path;
      }
      if (destinations) {
        for (const [path, target] of destinations) if (destination(path) !== target) return path;
      }
      return;
    },
    catch: invalid,
  }).pipe(Effect.flatMap((path) => (path ? Effect.fail(changed(path)) : Effect.void)));
}

const watch = Effect.fnUntraced(function* (target: string, modules: boolean) {
  let dirty = false;
  let available = true;
  const disable = () => {
    available = false;
  };
  yield* Effect.acquireRelease(
    Effect.try({
      try: () =>
        fs
          .watch(target, { recursive: true }, (...[, name]) => {
            if (!name || !modules || !name.split("/").some(volatile)) dirty = true;
          })
          .on("error", disable)
          .on("close", disable),
      catch: invalid,
    }),
    (watcher) => Effect.sync(() => watcher.close()),
  );
  return () => {
    const scan = dirty || !available;
    dirty = false;
    return scan;
  };
});

export const validation = Effect.fnUntraced(function* (
  target: string,
  stamps: Stamps,
  members: Stamps,
  scope?: Scope.Scope,
  destinations?: Destinations,
) {
  const full = unchanged(stamps, members, destinations);
  if (!scope || stamps.size <= 1024) {
    yield* full;
    return { validate: full, rescan: full };
  }
  const dirty = yield* Scope.provide(watch(target, members.has(target)), scope).pipe(
    Effect.catch(() => Effect.succeed(undefined)),
  );
  yield* full;
  const critical = new Map<string, string>();
  if (dirty) {
    for (const [path, value] of stamps) {
      if (path === target || path.includes("/.bin/") || path.endsWith("/package.json"))
        critical.set(path, value);
    }
  }
  const quick = unchanged(critical, members);
  let stale = false;
  const pending = singleFlight<void>("pending");
  const check = (force: boolean) => {
    const scan = Effect.suspend(() => {
      if (stale) return Effect.fail(changed(target));
      return force || !dirty || dirty() ? full : quick;
    }).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          stale = true;
        }),
      ),
    );
    return pending(force ? "full" : "validate", Effect.andThen(Effect.yieldNow, scan));
  };
  return { validate: check(false), rescan: check(true) };
});
