import * as fs from "node:fs";
import { basename } from "node:path";
import { Effect, Scope, Semaphore } from "effect";
import { singleFlight } from "./cache.ts";
import { changed, invalid } from "./errors.ts";
import { dependencyNames, destination, signature, type Stamp } from "./dependency.ts";
export { destination, volatile } from "./dependency.ts";

type Stamps = Map<string, Stamp>;

export function stamp(path: string) {
  const info = fs.lstatSync(path, { throwIfNoEntry: false, bigint: true });
  return info ? signature(info) : "absent";
}

// A workspace with no local packages may acquire its first node_modules
// directory when the test runner creates a cache.
export function installationStamp(path: string) {
  const info = fs.lstatSync(path, { throwIfNoEntry: false, bigint: true });
  if (!info) return "absent";
  if (!info.isDirectory()) return signature(info);
  return dependencyNames(path).length ? "installed" : "absent";
}

function matches(
  path: string,
  previous: Stamp,
  info: fs.BigIntStats,
  members: Map<string, string>,
) {
  if (info.dev !== previous.dev || info.ino !== previous.ino || info.mode !== previous.mode)
    return false;
  if (
    info.size === previous.size &&
    info.ctimeNs === previous.ctimeNs &&
    info.mtimeNs === previous.mtimeNs &&
    info.birthtimeNs === previous.birthtimeNs
  )
    return true;
  // Cache creation can change directory metadata without changing visible membership.
  const expected = members.get(path);
  return expected !== undefined && JSON.stringify(dependencyNames(path)) === expected;
}

type Destinations = Map<string, string | null>;

const batchSize = 4096;

const verifyTree = Effect.fnUntraced(function* (stamps: Stamps, members: Map<string, string>) {
  const paths = Array.from(stamps.keys());
  const previous = Array.from(stamps.values());

  async function check(start: number) {
    const batch = paths.slice(start, start + batchSize);
    const results = await Promise.allSettled(
      batch.map((path) => fs.promises.lstat(path, { bigint: true })),
    );
    for (let i = 0; i < batch.length; i++) {
      const path = batch[i];
      const prior = previous[start + i];
      const result = results[i];
      if (!path || !prior || !result) return invalid("Missing installation stamp");
      if (result.status === "rejected") return statError(path, result.reason);
      if (!matches(path, prior, result.value, members)) return changed(path);
    }
    return;
  }

  for (let start = 0; start < paths.length; start += batchSize) {
    // Drain each batch before releasing the validation lock, even on interruption.
    const mismatch = yield* Effect.uninterruptible(
      Effect.tryPromise({ try: () => check(start), catch: invalid }),
    );
    if (mismatch) return yield* mismatch;
  }
});

function statError(path: string, cause: unknown) {
  if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") return changed(path);
  return invalid(cause);
}

const verifyBindings = Effect.fnUntraced(function* <V>(
  entries: Map<string, V>,
  matches: (path: string, value: V) => boolean,
) {
  const size = 256;
  const paths = Array.from(entries.keys());
  const values = Array.from(entries.values());
  function check(start: number) {
    const end = Math.min(paths.length, start + size);
    for (let i = start; i < end; i++) {
      const path = paths[i];
      const value = values[i];
      if (path === undefined || value === undefined) return invalid("Missing binding");
      if (!matches(path, value)) return changed(path);
    }
    return;
  }
  for (let start = 0; start < paths.length; start += size) {
    if (start) yield* Effect.yieldNow;
    const mismatch = yield* Effect.try({ try: () => check(start), catch: invalid });
    if (mismatch) return yield* mismatch;
  }
});

export function unchanged(stamps: Map<string, string>) {
  return verifyBindings(stamps, (path, value) => {
    const modules =
      (value === "absent" || value === "installed") && basename(path) === "node_modules";
    return (modules ? installationStamp(path) : stamp(path)) === value;
  });
}

export const validation = Effect.fnUntraced(function* (
  target: string,
  stamps: Stamps,
  members: Map<string, string>,
  scope: Scope.Scope,
  destinations: Destinations,
) {
  let stale = false;
  const live = Effect.suspend(() => (stale ? Effect.fail(changed(target)) : Effect.void));
  const full = verifyTree(stamps, members).pipe(
    Effect.andThen(verifyBindings(destinations, (path, target) => destination(path) === target)),
    Effect.withSpan("tenet.sandbox.physicalValidation"),
  );
  const pending = singleFlight<void>("pending");
  const lock = yield* Semaphore.make(1);
  let generation = 0;
  const walk = Effect.gen(function* () {
    yield* Effect.yieldNow;
    // A later fence must recheck paths already visited before a yield.
    generation++;
    yield* live;
    yield* full;
  }).pipe(
    Effect.tapError(() =>
      Effect.sync(() => {
        stale = true;
      }),
    ),
    lock.withPermits(1),
  );
  const validate = Effect.suspend(() => pending(String(generation), walk));
  yield* Scope.addFinalizer(
    scope,
    Effect.sync(() => {
      stale = true;
    }),
  );
  return { live, validate };
});
