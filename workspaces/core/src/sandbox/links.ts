import { chmod, lstat, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { Effect } from "effect";
import { io, type SandboxMaterializeError } from "./errors.ts";
import { remainingProbeTime } from "./process.ts";

export function inside(root: string, target: string) {
  const path = relative(root, target);
  return path !== "" && path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}

// A tool can revoke access to output directories. Never chmod a linked dependency.
function restoreAccess(dir: string): Effect.Effect<void, SandboxMaterializeError> {
  return Effect.gen(function* () {
    if (!(yield* io(() => lstat(dir))).isDirectory()) return;
    yield* io(() => chmod(dir, 0o700));
    for (const entry of yield* io(() => readdir(dir, { withFileTypes: true }))) {
      if (entry.isDirectory()) yield* restoreAccess(join(dir, entry.name));
    }
  });
}

function dispose(dir: string) {
  const remove = io(() => rm(dir, { force: true, recursive: true, maxRetries: 3 }));
  return remove.pipe(
    Effect.catch(() => Effect.andThen(restoreAccess(dir), remove)),
    Effect.orDie,
  );
}

export const temporary = Effect.fnUntraced(function* () {
  const parent = yield* io(() => realpath(tmpdir()));
  yield* remainingProbeTime;
  return yield* Effect.acquireRelease(
    io(() => mkdtemp(join(parent, "tenet-view-"))),
    dispose,
  );
});
