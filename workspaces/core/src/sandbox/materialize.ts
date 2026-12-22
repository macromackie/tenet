import { chmod, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { Effect, Scope, Semaphore } from "effect";
import { scopedFlight } from "./cache.ts";
import { hash } from "./identity.ts";
import { type Installation, install, stageImages } from "./installation.ts";
import { temporary } from "./links.ts";
import { remainingProbeTime } from "./process.ts";
import { observe } from "./tracing.ts";
import { hashBytes, type Snapshot } from "../snapshot/index.ts";
import { io, materializeError } from "./errors.ts";
import { manifestIndex } from "./manifest.ts";
import type { Command } from "./model.ts";

const populate = Effect.fnUntraced(function* (view: Snapshot, cmd: Command, tree: string) {
  const { links } = yield* manifestIndex(view, cmd.files).pipe(Effect.mapError(materializeError));
  const parents = new Set(cmd.files.map(({ path }) => dirname(join(tree, path))));
  const parallel = { concurrency: 16, discard: true } satisfies {
    concurrency: number;
    discard: true;
  };
  yield* Effect.forEach(parents, (dir) => io(() => mkdir(dir, { recursive: true })), parallel);
  yield* Effect.forEach(
    cmd.files,
    Effect.fnUntraced(function* ({ path, entry }: Command["files"][number]) {
      if (entry.mode === "symlink") return;
      const bytes = yield* view.bytes(entry.hash).pipe(Effect.mapError(materializeError));
      if (hashBytes(bytes) !== entry.hash) return yield* materializeError("Corrupt input " + path);
      const mode = entry.mode === "executable" ? 0o500 : 0o400;
      yield* io(() => writeFile(join(tree, path), bytes, { flag: "wx", mode }));
    }),
    parallel,
  );
  for (const [path, dest] of links) {
    yield* io(() => symlink(posix.relative(dirname(path), dest), join(tree, path)));
  }
});

// Installation mounts are symlinks to separately scoped, read-only images.
const seal = Effect.fnUntraced(function* (tree: string) {
  const directories = new Set([tree]);
  for (const path of directories) {
    yield* remainingProbeTime;
    const children = yield* io(() => readdir(path, { withFileTypes: true }));
    for (const child of children) if (child.isDirectory()) directories.add(join(path, child.name));
    yield* io(() => chmod(path, 0o500));
  }
});

const stage = Effect.fn("tenet.sandbox.materialize")(function* (
  view: Snapshot,
  cmd: Command,
  images: readonly Installation[],
) {
  yield* Effect.annotateCurrentSpan("stage", true);
  const tree = join(yield* temporary(), "repo");
  yield* io(() => mkdir(join(tree, cmd.cwd), { recursive: true }));
  yield* remainingProbeTime;
  const [staged] = yield* Effect.all([stageImages(images), populate(view, cmd, tree)], {
    concurrency: 2,
  });
  const directories = yield* install(tree, staged);
  yield* seal(tree);
  yield* Effect.annotateCurrentSpan("materialized_files", cmd.files.length);
  return { tree, directories };
}, observe("materialize"));

export type Staged = Effect.Success<ReturnType<typeof stage>>;

export function materializations(scope: Scope.Scope) {
  const lanes = Semaphore.makeUnsafe(4);
  const share = scopedFlight<Staged>(scope);
  const requests = new Map<string, number>();
  return (
    view: Snapshot,
    cmd: Command,
    images: readonly Installation[],
    digest: string,
    hasCwd: boolean,
  ) => {
    // An otherwise absent working directory changes the observable tree.
    const extra = hasCwd || cmd.cwd === "." ? null : cmd.cwd;
    const key = hash([digest, extra, images.map((image) => image.logical)]);
    requests.set(key, (requests.get(key) ?? 0) + 1);
    return Effect.suspend(() => {
      const build = stage(view, cmd, images);
      // One-off commands with explicit mounts own those links only until exit.
      if (cmd.readOnlyLinks?.length && requests.get(key) === 1 && cmd.argv[0] !== "tsc")
        return build;
      return share(key, build.pipe(lanes.withPermits(1), Scope.provide(scope)));
    });
  };
}
