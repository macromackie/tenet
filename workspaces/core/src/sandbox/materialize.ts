import { realpathSync, statSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, posix } from "node:path";
import { Effect } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { invalid, io, materializeError, type SandboxInvalidError } from "./errors.ts";
import { inside, temporary } from "./links.ts";
import { freeze, install } from "./installation.ts";
import { manifestIndex, mountPaths } from "./manifest.ts";
import type { Command } from "./model.ts";
import { observe } from "./tracing.ts";

export type View = { root: string; cwd: string; scratch: string };

export { validateScope } from "./manifest.ts";

const directory = Effect.fnUntraced(function* (path: string) {
  if (!isAbsolute(path)) return yield* invalid("Expected an absolute dependency path");
  // Keep mount resolution in one turn so concurrent targets can share the pending stamp scan.
  const target = yield* Effect.try({
    try: () => {
      const resolved = realpathSync.native(path);
      return statSync(resolved).isDirectory() ? resolved : null;
    },
    catch: invalid,
  });
  if (!target) return yield* invalid("Expected a dependency directory");
  return target;
});

export const dependencies = Effect.fnUntraced(function* (
  view: Snapshot,
  cmd: Command,
): Effect.fn.Return<Command, SandboxInvalidError> {
  if (cmd.projectRoot === undefined) {
    if (cmd.readOnlyLinks?.length) return yield* invalid("Dependency links require a project root");
    return cmd;
  }
  const projectRoot = yield* directory(cmd.projectRoot);
  if (!cmd.readOnlyLinks?.length) return { ...cmd, projectRoot, readOnlyLinks: [] };
  const reserve = mountPaths(cmd);
  const readOnlyLinks = [];
  for (const item of cmd.readOnlyLinks) {
    const path = yield* view.file.input(item.path).pipe(Effect.mapError(invalid));
    const target = yield* directory(item.target);
    if (!inside(projectRoot, target)) return yield* invalid("Dependency outside project root");
    if (!reserve(path)) return yield* invalid("Overlapping dependency path");
    readOnlyLinks.push({ path, target });
  }
  return { ...cmd, projectRoot, readOnlyLinks };
});

export const populate = Effect.fnUntraced(function* (view: Snapshot, cmd: Command, tree: string) {
  const { links } = yield* manifestIndex(view, cmd.files).pipe(Effect.mapError(materializeError));
  const parents = new Set(cmd.files.map(({ path }) => dirname(join(tree, path))));
  const parallel = { concurrency: 16, discard: true } as const;
  yield* Effect.forEach(parents, (dir) => io(() => mkdir(dir, { recursive: true })), parallel);
  yield* Effect.forEach(
    cmd.files,
    Effect.fnUntraced(function* ({ path, entry }: Command["files"][number]) {
      if (entry.mode === "symlink") return;
      const bytes = yield* view.bytes(entry.hash).pipe(Effect.mapError(materializeError));
      const mode = entry.mode === "executable" ? 0o700 : 0o600;
      yield* io(() => writeFile(join(tree, path), bytes, { flag: "wx", mode }));
    }),
    parallel,
  );
  for (const [path, dest] of links) {
    yield* io(() => symlink(posix.relative(dirname(path), dest), join(tree, path)));
  }
});

export const materialize = Effect.fn("tenet.sandbox.materialize")(function* (
  view: Snapshot,
  cmd: Command,
) {
  const root = yield* temporary();
  const scratch = join(root, "scratch");
  const tree = join(root, "repo");
  const cwd = join(tree, cmd.cwd);
  yield* io(() => mkdir(scratch));
  yield* io(() => mkdir(cwd, { recursive: true }));
  yield* populate(view, cmd, tree);
  if (cmd.projectRoot) {
    const root = cmd.projectRoot;
    const images = yield* Effect.forEach(cmd.readOnlyLinks ?? [], (mount) => freeze(root, mount));
    yield* install(tree, images);
  }
  return { root, cwd, scratch };
}, observe("materialize"));
