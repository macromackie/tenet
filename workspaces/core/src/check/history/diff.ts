import { Effect } from "effect";
import {
  diff,
  hunks,
  Manifest,
  SnapshotMissingBlobError,
  type Change,
  type SideBytes,
} from "../../snapshot/index.ts";
import { parse, problem } from "../evidence/check-errors.ts";
import type { Project } from "../../contracts/index.ts";
import type { Archive } from "./sealed-run.ts";

type Comparison = { project: Project; previous: Archive | null };
const comparisons = new WeakMap<Manifest, WeakMap<Manifest | Archive, readonly Change[]>>();

const comparison = Effect.fnUntraced(function* (job: Comparison, previous: boolean) {
  const { base, head } = job.project.revision;
  const old = previous ? job.previous : null;
  if (previous && !old) return yield* problem("Previous comparison unavailable");

  // Pin each historical comparison to the verified archive that provided its bytes.
  const cache = comparisons.getOrInsertComputed(head.manifest, () => new WeakMap());
  const source = old ?? base.manifest;
  const hit = cache.get(source);
  if (hit) return { changes: hit, old };
  const before = old ? yield* parse(Manifest, yield* old.get(old.seal.head)) : base.manifest;
  const changes = cache.getOrInsertComputed(source, () => diff(before, head.manifest));
  return { changes, old };
});

function unambiguous(change: Change, all: readonly Change[]) {
  if (change.kind === "rename") return false;
  if (change.kind === "edit") return true;
  // An unmatched add/delete can have several candidate counterparts.
  const opposite = change.kind === "add" ? "delete" : "add";
  return !all.some((other) => other.kind === opposite);
}

export const changes = Effect.fn("tenet.review.diff")(function* (
  job: Comparison,
  previous: boolean,
  path?: string,
) {
  const { changes, old } = yield* comparison(job, previous);
  if (!path)
    return {
      items: changes.map(({ kind, before, after }) => ({
        kind,
        before: before?.path,
        after: after?.path,
      })),
      dependency: {},
      gaps: [],
    };
  const matches = changes.filter((c) => c.before?.path === path || c.after?.path === path);
  const change = matches[0];
  if (!change) return yield* problem("Path is outside this comparison");
  const result = yield* readHunks(change, job.project, old);
  if (result.gaps.length) return yield* problem(result.gaps.join(", "));
  const from = previous ? ("previous" as const) : ("base" as const);
  const local = matches.length === 1 && unambiguous(change, changes);
  const dependency = local ? { path, diff: { from, change, hunks: result.digest } } : {};
  return { items: result.lines, gaps: result.gaps, dependency };
});

function readHunks(change: Change, { revision }: Project, old: Archive | null) {
  const read: SideBytes = (id) => {
    if (id === change.after?.entry?.hash) return revision.head.bytes(id);
    if (!old) return revision.base.bytes(id);
    return old
      .get(id)
      .pipe(
        Effect.mapError(
          () => new SnapshotMissingBlobError({ message: "Historical bytes unavailable" }),
        ),
      );
  };
  const source = old ? { revision, history: old.manifest } : { revision };
  return hunks.compute(change, read, source);
}
