import { Effect, Metric } from "effect";
import { SnapshotNotFoundError, type SnapshotError } from "./errors.ts";
import { freezeGenerated } from "./generated.ts";
import { Git } from "./git.ts";
import type { Revision, Snapshot } from "./model.ts";
import { content, snapshot, type File } from "./inputs.ts";
import { revision } from "./overlay.ts";
import { hasGit, repository, unversioned, workingTree } from "./walk.ts";

const filesCaptured = Metric.counter("tenet.snapshot.files.total");

const current = Effect.fn("tenet.snapshot.workingTree")(function* (repo: string, git?: Git) {
  const mode = git ? "git" : "unversioned";
  yield* Effect.annotateCurrentSpan({ repo, mode });
  const { tree, tracked } = yield* workingTree(repo, git);
  const view = yield* snapshot(repo, tree, { tracked });
  yield* Metric.update(filesCaptured, tree.size);
  yield* Effect.logDebug("Captured working tree", { repo, mode, files: tree.size, id: view.id });
  return view;
});

export const capture = Effect.fn("tenet.snapshot.capture")(function* (
  root: string,
  base: string | null,
): Effect.fn.Return<Revision, SnapshotError> {
  yield* Effect.annotateCurrentSpan({ repo: root, mode: "revision", base });
  const dir = yield* repository(root);
  const git = (yield* hasGit(dir)) ? new Git(dir) : undefined;
  if (!git && base !== null) {
    return yield* new SnapshotNotFoundError({
      message: `Cannot resolve Git base outside a repository: ${base}`,
    });
  }
  const commit = git ? yield* git.base(base) : undefined;
  const tree = git && commit ? yield* git.tree(commit) : new Map<string, File>();
  const moves = git && commit ? yield* git.renames(commit) : new Map<string, string>();
  const before = yield* snapshot(dir, tree);
  const head = yield* current(dir, git);
  return yield* revision(before, head, moves, commit || null);
});

export const captureHead = Effect.fn("tenet.snapshot.captureHead")(function* (
  root: string,
): Effect.fn.Return<Snapshot, SnapshotError> {
  yield* Effect.annotateCurrentSpan({ repo: root, mode: "head" });
  const dir = yield* repository(root);
  return yield* current(dir, (yield* hasGit(dir)) ? new Git(dir) : undefined);
});

export const changedSince = Effect.fn("tenet.snapshot.changedSince")(function* (
  root: string,
  snapshotAtCapture: Snapshot,
): Effect.fn.Return<boolean, SnapshotError> {
  yield* Effect.annotateCurrentSpan({ repo: root, mode: "compare" });
  const original = yield* content(snapshotAtCapture);
  const head = yield* captureHead(root);
  if (original.ordinaryId && original.ordinaryId !== head.id) return true;
  const current = original.declarations
    ? yield* freezeGenerated(head, original.declarations)
    : head;
  return current.id !== original.host;
});

export const captureSeed = Effect.fn("tenet.snapshot.captureSeed")(function* (
  root: string,
  seed: string,
  baseSha: string | null,
): Effect.fn.Return<Snapshot | null, SnapshotError> {
  if (!baseSha) return null;
  const dir = yield* repository(root);
  if (!(yield* hasGit(dir))) return null;
  const tree = yield* new Git(dir).seed(seed, baseSha);
  return tree ? yield* snapshot(dir, tree) : null;
});

export type WorkingInventory = {
  head: string | null;
  tracked: readonly string[];
  paths: readonly string[];
  changed: readonly string[] | null;
};

export const inventory = Effect.fn("tenet.snapshot.inventory")(function* (
  root: string,
): Effect.fn.Return<WorkingInventory, SnapshotError> {
  const dir = yield* repository(root);
  if (yield* hasGit(dir)) return yield* new Git(dir).inventory();
  return { head: null, tracked: [], paths: (yield* unversioned(dir)).sort(), changed: null };
});
