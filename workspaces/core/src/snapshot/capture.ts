import { Context, Effect, Metric, Schedule, Schema } from "effect";
import { SnapshotNotFoundError, SnapshotInvalidError, type SnapshotError } from "./errors.ts";
import {
  gitRenames,
  gitInputs,
  knownDeletions,
  resolveGitBase,
  seedTree,
  unchangedIndex,
} from "./git.ts";
import { hasGit, repository, sameTree, workingTree } from "./walk.ts";
import { snapshot, content } from "./inputs.ts";
import { diff, type RenameHint } from "./diff.ts";
import { decode, GeneratedPath } from "./paths.ts";
import { freezeGenerated } from "./generated.ts";
import type { Revision, Snapshot } from "./model.ts";

const filesCaptured = Metric.counter("tenet.snapshot.files.total");
type GitInputs = Effect.Success<ReturnType<typeof gitInputs>>;
// The revision owns the verified bytes. An interleaved capture can only lose a cache hit.
let recent: WeakRef<Comparison> | undefined;
type Provenance = {
  comparison: Comparison;
  ref: string | null;
  refSha: string;
  hints: RenameHint[];
};
const origins = new WeakMap<Snapshot, Provenance>();

const resolve = Effect.fnUntraced(function* (repo: string | undefined, ref: string | null) {
  if (repo) return yield* resolveGitBase({ root: repo, ref });
  if (ref !== null)
    return yield* new SnapshotNotFoundError({
      message: "Cannot resolve Git base outside repository: " + ref,
    });
  return { head: "", base: "", refSha: "" };
});

function refs(repo: string | undefined, ref: string | null, missing: "gap" | "error") {
  const resolved = resolve(repo, ref);
  if (missing === "error") return resolved;
  return resolved.pipe(
    Effect.catchTag("SnapshotNotFoundError", () =>
      Effect.map(resolve(repo, null), ({ head }) => ({ head, base: "", refSha: "" })),
    ),
  );
}

type Comparison = Omit<GitInputs, "listing"> & {
  root: string;
  base: string;
  head: string;
};
type CaptureInput = { root: string; versioned: boolean; prior: Snapshot; comparison: Comparison };
const current = Effect.fn("tenet.snapshot.current")(function* (
  { root, versioned, prior, comparison }: CaptureInput,
  initial?: GitInputs["listing"],
) {
  const previous = yield* content(prior);
  const { tree, tracked, index } = yield* workingTree({
    root,
    versioned,
    prior: previous.tree,
    initial,
  });
  const moves = yield* renames(root, index, comparison);
  const same =
    previous.tracked !== undefined &&
    !previous.auxiliary &&
    sameTree(tree, previous.tree) &&
    sameTracking(tracked, previous.tracked);
  const view = same ? prior : yield* snapshot(root, tree, { tracked });
  return { view, moves };
});

function renames(root: string, index: Map<string, string> | null, comparison: Comparison) {
  if (!comparison.base || !index || unchangedIndex(comparison.refs, index))
    return Effect.succeed(new Map<string, string>());
  return gitRenames(root, comparison.base);
}

function sameTracking(
  a: ReadonlySet<string> | null | undefined,
  b: ReadonlySet<string> | null | undefined,
) {
  if (!a || !b) return a === b;
  return a.size === b.size && [...a].every((path) => b.has(path));
}

type Refs = Effect.Success<ReturnType<typeof refs>>;
function moved(initial: Refs, final: Refs) {
  return (
    initial.head !== final.head || initial.refSha !== final.refSha || initial.base !== final.base
  );
}
function changedMoves(now: Map<string, string>, hints: readonly RenameHint[]) {
  return now.size !== hints.length || hints.some(({ to, from }) => now.get(to) !== from);
}
const sameInputs = Effect.fnUntraced(function* (left: Snapshot, right: Snapshot) {
  if (left.id !== right.id) return false;
  const a = (yield* content(left)).tracked,
    b = (yield* content(right)).tracked;
  return sameTracking(a, b);
});
type Declarations = (source: string) => Effect.Effect<readonly string[], unknown>;
const declarations = Context.Reference<Declarations | undefined>("tenet/snapshot/declarations", {
  defaultValue: () => undefined,
});

const generated = Effect.fnUntraced(function* (view: Snapshot) {
  const inspect = yield* declarations;
  const config = view.file("tenet.toml");
  if (!inspect || !config || config.mode === "symlink") return [];
  const bytes = yield* view.bytes(config.hash);
  // Policy discovery owns config errors. Only validated literal paths can enter capture.
  const paths = yield* decode(bytes).pipe(
    Effect.flatMap(inspect),
    Effect.orElseSucceed(() => []),
  );
  return paths.filter(Schema.is(GeneratedPath));
});

const freeze = Effect.fn("tenet.snapshot.freezeGenerated")(function* (
  view: Snapshot,
  paths: readonly string[],
  comparison: Comparison,
) {
  const capture = freezeGenerated(view, paths);
  if (!comparison.base || comparison.head !== comparison.base) return yield* capture;
  // HEAD minus the captured index is exactly the no-renames deletion set.
  const { tracked } = yield* content(view);
  const deleted = new Set(paths.filter((path) => comparison.tree.has(path) && !tracked?.has(path)));
  return yield* capture.pipe(Effect.provideService(knownDeletions, deleted));
});

const firstView = Effect.fnUntraced(function* (input: CaptureInput, listing: GitInputs["listing"]) {
  const { view: first, moves } = yield* current(input, listing);
  const hints = Array.from(moves, ([to, from]) => ({ from, to }));
  const paths = yield* generated(first);
  const head = paths.length ? yield* freeze(first, paths, input.comparison) : first;
  return { first, paths, head, hints };
});

const verifyView = Effect.fnUntraced(function* (
  input: CaptureInput,
  { first, paths, head, hints }: Effect.Success<ReturnType<typeof firstView>>,
) {
  const { view: second, moves } = yield* current({ ...input, prior: first });
  if (changedMoves(moves, hints) || !(yield* sameInputs(first, second)))
    return yield* new SnapshotInvalidError({ message: "Repository changed during capture" });
  if (paths.length && !(yield* sameInputs(head, yield* freeze(second, paths, input.comparison))))
    return yield* new SnapshotInvalidError({ message: "Generated inputs changed during capture" });
  return head;
});

const once = Effect.fnUntraced(function* (
  root: string,
  ref: string | null,
  missing: "gap" | "error",
): Effect.fn.Return<Revision, SnapshotError> {
  const versioned = yield* hasGit(root);
  const repo = versioned ? root : undefined;
  const initial = yield* refs(repo, ref, missing);
  const { listing, ...git } = yield* gitInputs(root, initial.base, versioned);
  const base = yield* snapshot(root, git.tree);
  const comparison = { root, ...git, ...initial };
  const input = { root, versioned, prior: base, comparison };
  const first = yield* firstView(input, listing);
  const { hints } = first;
  // Finish both views before surfacing a later Git failure so a concurrent edit can retry.
  const [head, final, stillVersioned] = yield* Effect.all(
    [
      verifyView(input, first),
      Effect.result(refs(repo, ref, missing)),
      Effect.result(hasGit(root)),
    ],
    { concurrency: 3 },
  );
  const resolved = yield* Effect.fromResult(final);
  if (moved(initial, resolved) || versioned !== (yield* Effect.fromResult(stillVersioned)))
    return yield* new SnapshotInvalidError({ message: "Repository changed during capture" });
  recent = new WeakRef(comparison);
  origins.set(base, { comparison, ref, refSha: initial.refSha, hints });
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

const captureTree = Effect.fn("tenet.snapshot.capture")(function* (
  root: string,
  base: string | null,
  missing: "gap" | "error" = "error",
) {
  const dir = yield* repository(root);
  return yield* once(dir, base, missing).pipe(
    Effect.retry({ schedule: Schedule.recurs(1), while: (e) => e._tag === "SnapshotInvalidError" }),
  );
});

// Bulk readers get one private copy per requested file, just like Snapshot.bytes.
const reader = Effect.fnUntraced(function* (view: Snapshot) {
  const { tree, auxiliary } = yield* content(view);
  return (path: string) => {
    const file = tree.get(path) ?? auxiliary?.get(path);
    return file && new Uint8Array(file.data);
  };
});

export const capture = Object.assign(captureTree, {
  reader,
  withGenerated: (inspect: Declarations) => Effect.provideService(declarations, inspect),
});

export const captureGenerated = Effect.fn("tenet.snapshot.captureGenerated")(function* (
  revision: Revision,
  paths: readonly string[],
): Effect.fn.Return<Revision, SnapshotError> {
  const frozen = (yield* content(revision.head)).declarations;
  if (frozen && (yield* declarations)) {
    const requested = paths.toSorted();
    if (frozen.length === paths.length && frozen.every((path, i) => path === requested[i]))
      return revision;
    return yield* new SnapshotInvalidError({ message: "Generated declarations changed" });
  }
  const origin = origins.get(revision.base);
  if (!origin) return yield* new SnapshotInvalidError({ message: "Unknown revision" });
  const head = yield* freeze(revision.head, paths, origin.comparison);
  if (yield* changedSince({ ...revision, head }))
    return yield* new SnapshotInvalidError({
      message: "Repository changed while capturing generated declarations",
    });
  const { hints } = origin;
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
  const versioned = yield* hasGit(revision.root);
  const repo = versioned ? revision.root : undefined;
  const now = yield* refs(repo, origin.ref, origin.refSha ? "error" : "gap").pipe(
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
  const { comparison, hints } = origin;
  const { declarations } = yield* content(revision.head);
  const { view, moves } = yield* current({
    root: revision.root,
    versioned,
    prior: revision.head,
    comparison,
  });
  if (changedMoves(moves, hints)) return true;
  const actual = declarations ? yield* freeze(view, declarations, comparison) : view;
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
  const prior = recent?.deref();
  const blobs = prior?.root === dir && prior.base === baseSha ? prior.blobs : undefined;
  const tree = yield* seedTree(dir, seed, baseSha, blobs);
  return tree ? yield* snapshot(dir, tree) : null;
});
