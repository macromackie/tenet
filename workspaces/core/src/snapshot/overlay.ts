import { Effect, Schema } from "effect";
import { invalid, type SnapshotError } from "./errors.ts";
import { Change, type Revision, type Snapshot, SnapshotOverlay } from "./model.ts";
import { content, file, snapshot, type Tree } from "./inputs.ts";
import { normalize } from "./paths.ts";

function hintedMoves(base: Tree, head: Tree, hints: ReadonlyMap<string, string>) {
  const moves = new Map<string, string>();
  const used = new Set<string>();
  for (const [path, from] of hints) {
    if (!base.has(path) && head.has(path) && base.has(from) && !head.has(from)) {
      moves.set(path, from);
      used.add(from);
    }
  }
  return { moves, used };
}

function detectMoves(base: Tree, head: Tree, hints: ReadonlyMap<string, string>) {
  const { moves, used } = hintedMoves(base, head, hints);
  const deleted = new Map<string, string[]>();
  for (const [path, { entry }] of base) {
    if (head.has(path) || used.has(path)) continue;
    const candidates = deleted.get(entry.hash) ?? [];
    candidates.push(path);
    deleted.set(entry.hash, candidates);
  }
  for (const [path, { entry }] of head) {
    if (base.has(path) || moves.has(path)) continue;
    const from = deleted.get(entry.hash)?.shift();
    if (from) moves.set(path, from);
  }
  return moves;
}

function changesBetween(before: Tree, after: Tree, hints: ReadonlyMap<string, string>) {
  const moves = detectMoves(before, after, hints);
  const moved = new Set(moves.values());
  const changes: Change[] = [];
  const paths = new Set([...before.keys(), ...after.keys()]);
  for (const path of [...paths].sort()) {
    if (moved.has(path)) continue;
    const from = moves.get(path);
    const old = before.get(path)?.entry;
    const current = after.get(path)?.entry;
    if (from) changes.push({ kind: "rename", path, from });
    else if (!old) changes.push({ kind: "add", path });
    else if (!current) changes.push({ kind: "delete", path });
    else if (old.hash !== current.hash || old.mode !== current.mode)
      changes.push({ kind: "edit", path });
  }
  return changes;
}

const encodeChanges = Schema.encodeEffect(Schema.Array(Change));
const decodeOverlay = Schema.decodeUnknownEffect(SnapshotOverlay);

export function revision(
  base: Snapshot,
  head: Snapshot,
  hints: ReadonlyMap<string, string>,
  baseSha: string | null = null,
) {
  return Effect.gen(function* () {
    const before = yield* content(base);
    const after = yield* content(head);
    const changes = yield* encodeChanges(changesBetween(before.tree, after.tree, hints)).pipe(
      Effect.mapError(invalid),
    );
    changes.forEach(Object.freeze);
    return Object.freeze({ base, head, baseSha, changes: Object.freeze(changes) });
  });
}

export const overlay = Effect.fn("tenet.snapshot.overlay")(function* (
  rev: Revision,
  edits: SnapshotOverlay,
): Effect.fn.Return<Revision, SnapshotError> {
  const original = yield* content(rev.head);
  yield* Effect.annotateCurrentSpan({ repo: original.repo, mode: "overlay" });
  const validated = yield* decodeOverlay(edits).pipe(Effect.mapError(invalid));
  const tree = new Map(original.tree);
  for (const edit of validated) {
    const path = normalize(edit.path);
    if (edit.text === null) {
      tree.delete(path);
      continue;
    }
    const mode = tree.get(path)?.entry.mode === "executable" ? "executable" : "file";
    tree.set(path, file(new TextEncoder().encode(edit.text), mode));
  }
  const moves = new Map<string, string>();
  for (const change of rev.changes) {
    if (change.kind === "rename") moves.set(change.path, change.from);
  }
  const head = yield* snapshot(original.repo, tree, original.host);
  return yield* revision(rev.base, head, moves, rev.baseSha);
});
