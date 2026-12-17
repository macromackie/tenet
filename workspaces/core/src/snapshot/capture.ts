import { Effect, Metric, Schedule } from "effect";
import { SnapshotNotFoundError, SnapshotInvalidError, type SnapshotError } from "./errors.ts";
import { Git, resolveGitBase } from "./git.ts";
import { hasGit, repository, workingTree } from "./walk.ts";
import { snapshot, content, type File } from "./inputs.ts";
import { diff, type RenameHint } from "./diff.ts";
import { freezeGenerated } from "./generated.ts";
import type { Revision, Snapshot } from "./model.ts";

const filesCaptured = Metric.counter("tenet.snapshot.files.total");
type Provenance = { ref: string | null; refSha: string; hints: RenameHint[] };
const origins = new WeakMap<Snapshot, Provenance>();

const resolve = Effect.fnUntraced(function* (git: Git | undefined, ref: string | null) {
  if (git) return yield* resolveGitBase({ root: git.root, ref });
  if (ref !== null)
    return yield* new SnapshotNotFoundError({
      message: "Cannot resolve Git base outside repository: " + ref,
    });
  return { head: "", base: "", refSha: "" };
});

function refs(git: Git | undefined, ref: string | null, missing: "gap" | "error") {
  const resolved = resolve(git, ref);
  if (missing === "error") return resolved;
  return resolved.pipe(
    Effect.catchTag("SnapshotNotFoundError", () =>
      Effect.map(resolve(git, null), ({ head }) => ({ head, base: "", refSha: "" })),
    ),
  );
}

const current = Effect.fn("tenet.snapshot.current")(function* (
  root: string,
  git: Git | undefined,
  prior: Snapshot,
) {
  const { tree, tracked } = yield* workingTree(root, git, (yield* content(prior)).tree);
  return yield* snapshot(root, tree, { tracked });
});

type Refs = Effect.Success<ReturnType<typeof refs>>;
function moved(initial: Refs, final: Refs) {
  return (
    initial.head !== final.head || initial.refSha !== final.refSha || initial.base !== final.base
  );
}
const provenanceChanged = Effect.fnUntraced(function* (
  git: Git | undefined,
  base: string,
  hints: readonly RenameHint[],
) {
  if (!git || !base) return false;
  const now = yield* git.renames(base);
  return now.size !== hints.length || hints.some(({ to, from }) => now.get(to) !== from);
});
const sameInputs = Effect.fnUntraced(function* (left: Snapshot, right: Snapshot) {
  if (left.id !== right.id) return false;
  const a = (yield* content(left)).tracked,
    b = (yield* content(right)).tracked;
  if (!a || !b) return a === b;
  return a.size === b.size && [...a].every((path) => b.has(path));
});
const comparison = Effect.fnUntraced(function* (git: Git | undefined, base: string) {
  if (!git || !base) return { tree: new Map<string, File>(), hints: [] };
  const tree = yield* git.tree(base);
  const moves = yield* git.renames(base);
  return { tree, hints: Array.from(moves, ([to, from]) => ({ from, to })) };
});
const once = Effect.fnUntraced(function* (
  root: string,
  ref: string | null,
  missing: "gap" | "error",
): Effect.fn.Return<Revision, SnapshotError> {
  const git = (yield* hasGit(root)) ? new Git(root) : undefined;
  const initial = yield* refs(git, ref, missing);
  const { tree, hints } = yield* comparison(git, initial.base);
  const base = yield* snapshot(root, tree);
  const head = yield* current(root, git, base);
  const check = yield* current(root, git, head);
  const final = yield* refs(git, ref, missing);
  if (
    !(yield* sameInputs(head, check)) ||
    moved(initial, final) ||
    (yield* provenanceChanged(git, initial.base, hints)) ||
    Boolean(git) !== (yield* hasGit(root))
  )
    return yield* new SnapshotInvalidError({ message: "Repository changed during capture" });
  origins.set(base, { ref, refSha: initial.refSha, hints });
  yield* Metric.update(filesCaptured, head.manifest.members.length);
  yield* Effect.logDebug("Captured working tree", {
    id: head.id,
    files: head.manifest.members.length,
  });
  return Object.freeze({
    root,
    base,
    head,
    baseSha: initial.base || null,
    headSha: initial.head || null,
    changes: diff(base.manifest, head.manifest, hints),
  });
});

export const capture = Effect.fn("tenet.snapshot.capture")(function* (
  root: string,
  base: string | null,
  missing: "gap" | "error" = "error",
) {
  const dir = yield* repository(root);
  return yield* once(dir, base, missing).pipe(
    Effect.retry({ schedule: Schedule.recurs(1), while: (e) => e._tag === "SnapshotInvalidError" }),
  );
});

export const captureGenerated = Effect.fn("tenet.snapshot.captureGenerated")(function* (
  revision: Revision,
  paths: readonly string[],
): Effect.fn.Return<Revision, SnapshotError> {
  const head = yield* freezeGenerated(revision.head, paths);
  if (yield* changedSince(revision))
    return yield* new SnapshotInvalidError({
      message: "Repository changed while capturing generated declarations",
    });
  const hints = origins.get(revision.base)?.hints;
  return Object.freeze({
    ...revision,
    head,
    changes: diff(revision.base.manifest, head.manifest, hints),
  });
});

export const changedSince = Effect.fn("tenet.snapshot.changedSince")(function* (
  revision: Revision,
) {
  const origin = origins.get(revision.base);
  if (!origin) return yield* new SnapshotInvalidError({ message: "Unknown revision" });
  const git = (yield* hasGit(revision.root)) ? new Git(revision.root) : undefined;
  const now = yield* refs(git, origin.ref, origin.refSha ? "error" : "gap").pipe(
    Effect.catchTag("SnapshotNotFoundError", () => Effect.succeed(null)),
  );
  if (
    !now ||
    moved(
      { refSha: origin.refSha, head: revision.headSha ?? "", base: revision.baseSha ?? "" },
      now,
    )
  )
    return true;
  if (yield* provenanceChanged(git, now.base, origin.hints)) return true;
  const { declarations } = yield* content(revision.head);
  const view = yield* current(revision.root, git, revision.head);
  const actual = declarations ? yield* freezeGenerated(view, declarations) : view;
  return !(yield* sameInputs(actual, revision.head));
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
