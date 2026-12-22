import { Effect } from "effect";
import {
  diff,
  hunks,
  Manifest,
  SnapshotMissingBlobError,
  fingerprint,
  type Change,
  type DiffPage,
} from "../../snapshot/index.ts";
import { parse, problem } from "../evidence/check-errors.ts";
import type { Project } from "../../contracts/index.ts";
import type { Archive } from "./sealed-run.ts";

type Comparison = { project: Project; previous: Archive | null };
const comparisons = new WeakMap<Manifest, Map<Manifest["id"], readonly Change[]>>();
function comparison({ before, after }: { before: Manifest; after: Manifest }) {
  const cache = comparisons.getOrInsertComputed(after, () => new Map());
  return cache.getOrInsertComputed(before.id, () => diff(before, after));
}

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
  const { base, head } = job.project.revision;
  const old = job.previous;
  if (previous && !old) return yield* problem("Previous comparison unavailable");
  const before =
    previous && old ? yield* parse(Manifest, yield* old.get(old.seal.head)) : base.manifest;
  const changes = comparison({ before, after: head.manifest });
  if (!path)
    return {
      items: changes.map(({ kind, before, after }) => ({
        kind,
        before: before?.path,
        after: after?.path,
      })),
      gaps: [],
    };
  const matches = changes.filter((c) => c.before?.path === path || c.after?.path === path);
  const change = matches[0];
  if (!change) return yield* problem("Path is outside this comparison");
  const lines = yield* readHunks(change, job, previous);
  const from = previous ? ("previous" as const) : ("base" as const);
  const local = matches.length === 1 && unambiguous(change, changes);
  const dependency = local ? { path, diff: { from, change, hunks: fingerprint(lines) } } : {};
  return { items: lines, gaps: [], dependency };
});

const readHunks = Effect.fnUntraced(function* (change: Change, job: Comparison, previous: boolean) {
  const { base, head } = job.project.revision;
  const old = job.previous;
  const lines = [];
  let next: string | null = null;
  do {
    const chunk: DiffPage = yield* hunks(
      change,
      (id) => {
        if (id === change.after?.entry?.hash) return head.bytes(id);
        if (!previous || !old) return base.bytes(id);
        return old
          .get(id)
          .pipe(
            Effect.mapError(
              () => new SnapshotMissingBlobError({ message: "Historical bytes unavailable" }),
            ),
          );
      },
      next,
    ).pipe(Effect.mapError((e) => problem(e.message)));
    if (chunk.gaps.length) return yield* problem(chunk.gaps.join(", "));
    lines.push(...chunk.lines);
    next = chunk.next;
  } while (next !== null);
  return lines;
});
