import { lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { SnapshotInvalidError, type SnapshotError } from "./errors.ts";
import { Git } from "./git.ts";
import { content, snapshot, type File } from "./inputs.ts";
import type { Revision, Snapshot } from "./model.ts";
import { revise } from "./overlay.ts";
import { ambiguous, generatedPaths } from "./paths.ts";
import { io, regularFile } from "./walk.ts";

const limit = 16 * 1024 ** 2;
const diskFile = Effect.fn("tenet.snapshot.generatedFile")(function* (root: string, path: string) {
  let name = root;
  const parts = path.split("/");
  for (const [index, part] of parts.entries()) {
    name = join(name, part);
    const info = yield* io(path, () => lstat(name)).pipe(
      Effect.catchTag("SnapshotNotFoundError", (error) => {
        const { cause } = error;
        if (cause instanceof Error && "code" in cause && cause.code === "ENOENT")
          return Effect.succeed(null);
        return Effect.fail(error);
      }),
    );
    if (!info) return null;
    if (info.isSymbolicLink() || name !== (yield* io(path, () => realpath(name))))
      return yield* ambiguous(path);
    if (index < parts.length - 1) {
      if (!info.isDirectory()) return yield* ambiguous(path);
      continue;
    }
    if (!info.isFile()) return yield* ambiguous(path);
    return yield* regularFile(path, name, info, limit);
  }
  return null;
});

function ordinary(
  tracked: ReadonlySet<string> | null,
  deleted: Set<string>,
  path: string,
  visible?: File,
) {
  return tracked ? tracked.has(path) || deleted.has(path) : !!visible;
}

const split = Effect.fnUntraced(function* (
  repo: string,
  tree: Map<string, File>,
  declarations: string[],
  tracked: ReadonlySet<string> | null,
) {
  const deleted = tracked ? yield* new Git(repo).stagedDeletions() : new Set<string>();
  const auxiliary = new Map<string, File | null>();
  for (const path of declarations) {
    const visible = tree.get(path);
    if (visible?.entry.mode === "symlink") return yield* ambiguous(path);
    if (ordinary(tracked, deleted, path, visible)) continue;
    if (visible && visible.data.length > limit) return yield* ambiguous(path);
    const item = visible ?? (yield* diskFile(repo, path));
    tree.delete(path);
    auxiliary.set(path, item);
  }
  return auxiliary;
});

export const freezeGenerated = Effect.fnUntraced(function* (
  head: Snapshot,
  paths: readonly string[],
) {
  const original = yield* content(head);
  const { repo, tracked } = original;
  if (original.virtual || original.auxiliary || tracked === undefined)
    return yield* new SnapshotInvalidError({ message: "Expected an ordinary working tree" });
  const tree = new Map(original.tree);
  const declarations = yield* generatedPaths(paths, tree.keys());
  const auxiliary = yield* split(repo, tree, declarations, tracked);
  if (!auxiliary.size) return head;
  const visible = new Set(declarations.filter((path) => original.tree.has(path)));
  return yield* snapshot(repo, tree, {
    tracked,
    auxiliary,
    declarations,
    visible,
    ordinaryId: head.id,
  });
});

export const captureGenerated = Effect.fn("tenet.snapshot.captureGenerated")(function* (
  revision: Revision,
  paths: readonly string[],
): Effect.fn.Return<Revision, SnapshotError> {
  const head = yield* freezeGenerated(revision.head, paths);
  return head === revision.head ? revision : yield* revise(revision, head);
});
