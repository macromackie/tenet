import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, posix, relative } from "node:path";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import {
  invalid,
  io,
  materializeError,
  type SandboxInvalidError,
  type SandboxMaterializeError,
} from "./errors.ts";
import { entries, mountReadOnlyLink } from "./links.ts";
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

export function inside(root: string, target: string) {
  const path = relative(root, target);
  return path !== "" && path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}

const directory = Effect.fnUntraced(function* (path: string) {
  if (!isAbsolute(path)) return yield* invalid("Expected an absolute dependency path");
  const target = yield* io(() => realpath(path)).pipe(Effect.mapError(invalid));
  const info = yield* io(() => stat(target)).pipe(Effect.mapError(invalid));
  if (!info.isDirectory()) return yield* invalid("Expected a dependency directory");
  return target;
});

function overlaps(left: string, right: string) {
  return left === right || left.startsWith(right + "/") || right.startsWith(left + "/");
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
  const paths = cmd.files.map((item) => item.path);
  const readOnlyLinks = [];
  for (const item of cmd.readOnlyLinks ?? []) {
    const path = yield* view.file.input(item.path).pipe(Effect.mapError(invalid));
    const target = yield* directory(item.target);
    if (!inside(projectRoot, target)) return yield* invalid("Dependency outside project root");
    if (
      paths.some((other) => overlaps(path, other)) ||
      cmd.cwd === path ||
      cmd.cwd.startsWith(path + "/")
    ) {
      return yield* invalid("Overlapping dependency path");
    }
    paths.push(path);
    readOnlyLinks.push({ path, target });
  }
  return { ...cmd, projectRoot, readOnlyLinks };
});

const populate = Effect.fnUntraced(function* (view: Snapshot, cmd: Command, tree: string) {
  const files = new Set<string>();
  const links = new Map<string, string>();
  for (const { path, entry } of cmd.files) {
    const name = join(tree, path);
    const bytes = yield* view.bytes(entry.hash).pipe(Effect.mapError(materializeError));
    yield* io(() => mkdir(dirname(name), { recursive: true }));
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
  }
  // Create parents before links can redirect writes to the host.
  const mounts = cmd.readOnlyLinks ?? [];
  for (const { path } of mounts) {
    yield* io(() => mkdir(dirname(join(tree, path)), { recursive: true }));
  }
  for (const [path, target] of links) {
    const dest = posix.join(dirname(path), target);
    if (posix.isAbsolute(target) || !files.has(dest)) {
      return yield* materializeError(`Unscoped symlink: ${path}`);
    }
    yield* io(() => symlink(posix.relative(dirname(path), dest), join(tree, path)));
  }
  for (const { path, target } of mounts) {
    yield* mountReadOnlyLink(tree, cmd.projectRoot, path, target);
  }
});

// A tool can remove access to its own output directories. Never chmod a linked dependency.
function restoreAccess(dir: string): Effect.Effect<void, SandboxMaterializeError> {
  return Effect.gen(function* () {
    if (!(yield* io(() => lstat(dir))).isDirectory()) return;
    yield* io(() => chmod(dir, 0o700));
    for (const entry of yield* entries(dir)) {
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

export const materialize = Effect.fn("tenet.sandbox.materialize")(function* (
  view: Snapshot,
  cmd: Command,
) {
  const parent = yield* io(() => realpath(tmpdir()));
  const root = yield* Effect.acquireRelease(
    io(() => mkdtemp(join(parent, "tenet-view-"))),
    dispose,
  );
  const scratch = join(root, "scratch");
  const tree = join(root, "repo");
  const cwd = join(tree, cmd.cwd);
  yield* io(() => mkdir(scratch));
  yield* io(() => mkdir(cwd, { recursive: true }));
  yield* populate(view, cmd, tree);
  return { root, cwd, scratch };
}, observe("materialize"));
