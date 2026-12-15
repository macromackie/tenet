import { realpathSync, statSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { invalid, io, materializeError, type SandboxInvalidError } from "./errors.ts";
import { inside, temporary } from "./links.ts";
import { freeze, install } from "./installation.ts";
import { ancestors } from "./metadata.ts";
import { Command } from "./model.ts";
import { observe } from "./tracing.ts";

export type View = { root: string; cwd: string; scratch: string };

const decode = Schema.decodeUnknownEffect(Command, { onExcessProperty: "error" });

export const validateScope = Effect.fnUntraced(function* (view: Snapshot, raw: Command) {
  const cmd = yield* decode(raw).pipe(Effect.mapError(invalid));
  const cwd = yield* view.exists.input(cmd.cwd).pipe(Effect.mapError(invalid));
  const paths = new Set<string>();
  const files = [];
  for (const item of cmd.files) {
    const path = yield* view.file.input(item.path).pipe(Effect.mapError(invalid));
    if (paths.has(path)) return yield* invalid(`Duplicate input: ${path}`);
    paths.add(path);
    const entry = yield* view.file
      .evaluate({ get: () => Effect.die("Expected a snapshot input") }, path)
      .pipe(
        Effect.mapError(invalid),
        Effect.catchDefect((cause) => Effect.fail(invalid(cause))),
      );
    if (!entry || entry.hash !== item.entry.hash || entry.mode !== item.entry.mode) {
      return yield* invalid(`Input does not match snapshot: ${path}`);
    }
    files.push({ path, entry });
  }
  return { ...cmd, cwd, files };
});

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

function mountPaths(cmd: Command) {
  const occupied = new Set<string>();
  const directories = new Set(ancestors(cmd.cwd));
  function add(path: string) {
    occupied.add(path);
    for (const parent of ancestors(dirname(path))) {
      if (directories.has(parent)) break;
      directories.add(parent);
    }
  }
  for (const file of cmd.files) add(file.path);
  return (path: string) => {
    if (directories.has(path)) return false;
    for (const parent of ancestors(path)) if (occupied.has(parent)) return false;
    add(path);
    return true;
  };
}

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
  const files = new Set<string>();
  const links = new Map<string, string>();
  const parents = new Set(cmd.files.map(({ path }) => dirname(join(tree, path))));
  const parallel = { concurrency: 16, discard: true } as const;
  yield* Effect.forEach(parents, (dir) => io(() => mkdir(dir, { recursive: true })), parallel);
  yield* Effect.forEach(
    cmd.files,
    Effect.fnUntraced(function* ({ path, entry }: Command["files"][number]) {
      const name = join(tree, path);
      const bytes = yield* view.bytes(entry.hash).pipe(Effect.mapError(materializeError));
      if (entry.mode === "symlink") {
        const target = yield* Effect.try({
          try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
          catch: materializeError,
        });
        links.set(path, target);
      } else {
        const mode = entry.mode === "executable" ? 0o700 : 0o600;
        yield* io(() => writeFile(name, bytes, { flag: "wx", mode }));
        files.add(path);
      }
    }),
    parallel,
  );
  for (const [path, target] of links) {
    const dest = posix.join(dirname(path), target);
    if (posix.isAbsolute(target) || !files.has(dest)) {
      return yield* materializeError(`Unscoped symlink: ${path}`);
    }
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
