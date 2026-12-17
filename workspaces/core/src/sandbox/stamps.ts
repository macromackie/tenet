import * as fs from "node:fs";
import { basename } from "node:path";
import { Effect, Scope } from "effect";
import { singleFlight } from "./cache.ts";
import { changed, invalid } from "./errors.ts";

type Stamps = Map<string, string>;

export function signature(info: fs.BigIntStats) {
  return [
    info.dev,
    info.ino,
    info.mode,
    info.size,
    info.ctimeNs,
    info.mtimeNs,
    info.birthtimeNs,
  ].join("/");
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
        const modules =
          (value === "absent" || value === "installed") && basename(path) === "node_modules";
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

export const validation = Effect.fnUntraced(function* (
  target: string,
  stamps: Stamps,
  members: Stamps,
  scope: Scope.Scope,
  destinations: Destinations,
) {
  let stale = false;
  const live = Effect.suspend(() => (stale ? Effect.fail(changed(target)) : Effect.void));
  const full = unchanged(stamps, members, destinations).pipe(
    Effect.withSpan("tenet.sandbox.physicalValidation"),
  );
  const pending = singleFlight<void>("pending");
  const validate = pending(
    "validate",
    // Let concurrent commands join before the synchronous metadata walk.
    Effect.andThen(Effect.yieldNow, Effect.andThen(live, full)).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          stale = true;
        }),
      ),
    ),
  );
  yield* Scope.addFinalizer(
    scope,
    Effect.sync(() => {
      stale = true;
    }),
  );
  return { live, validate };
});
