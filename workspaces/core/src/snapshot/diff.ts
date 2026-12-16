import type { Manifest } from "./manifest.ts";
import type { Change, Member } from "./model.ts";
export type RenameHint = { readonly from: string; readonly to: string };

function groups(members: Iterable<Member>) {
  const result = new Map<string, Member[]>();
  for (const m of members) {
    if (!m.entry) continue;
    const key = [m.lane, m.entry.hash, m.entry.mode === "symlink"].join(":");
    result.getOrInsertComputed(key, () => []).push(m);
  }
  return result;
}

function pair(
  deletes: Map<string, Member>,
  adds: Map<string, Member>,
  hints: readonly RenameHint[],
  changes: Change[],
) {
  function join(before: Member, after: Member, match: "exact" | "hint") {
    if (
      !before.entry ||
      !after.entry ||
      before.lane !== after.lane ||
      (before.entry.mode === "symlink") !== (after.entry.mode === "symlink")
    )
      return;
    deletes.delete(before.path);
    adds.delete(after.path);
    changes.push({ kind: "rename", before, after, match });
  }
  const destinations = groups(adds.values());
  for (const [key, old] of groups(deletes.values())) {
    const targets = destinations.get(key);
    if (old.length === 1 && targets?.length === 1 && old[0] && targets[0])
      join(old[0], targets[0], "exact");
  }
  for (const { from, to } of uniqueHints(hints)) {
    const a = deletes.get(from),
      b = adds.get(to);
    if (a && b) join(a, b, "hint");
  }
}
function uniqueHints(hints: readonly RenameHint[]) {
  const fromCounts = new Map<string, number>();
  const toCounts = new Map<string, number>();
  for (const { from, to } of hints) {
    fromCounts.set(from, (fromCounts.get(from) ?? 0) + 1);
    toCounts.set(to, (toCounts.get(to) ?? 0) + 1);
  }
  return hints.filter(({ from, to }) => fromCounts.get(from) === 1 && toCounts.get(to) === 1);
}
function key(change: Change) {
  const m = change.after ?? change.before;
  return [m?.path, m?.lane, change.kind, change.before?.path].join("\0");
}
function order(a: Change, b: Change) {
  const left = key(a),
    right = key(b);
  return left < right ? -1 : Number(left > right);
}

function compareEntries(a: Member, b: Member, changes: Change[]) {
  if (a.lane !== b.lane) {
    changes.push(
      { kind: "delete", before: a, after: null, match: null },
      { kind: "add", before: null, after: b, match: null },
    );
  } else if (a.entry?.hash !== b.entry?.hash || a.entry?.mode !== b.entry?.mode) {
    changes.push({ kind: "edit", before: a, after: b, match: null });
  }
}
function merge(left: readonly Member[], right: readonly Member[], changes: Change[]) {
  const deletes = new Map<string, Member>(),
    adds = new Map<string, Member>();
  let i = 0,
    j = 0;
  while (i < left.length && j < right.length) {
    const a = left[i],
      b = right[j];
    if (!a || !b) break;
    if (a.path < b.path) {
      deletes.set(a.path, a);
      i++;
    } else if (b.path < a.path) {
      adds.set(b.path, b);
      j++;
    } else {
      compareEntries(a, b, changes);
      i++;
      j++;
    }
  }
  for (const a of left.slice(i)) deletes.set(a.path, a);
  for (const b of right.slice(j)) adds.set(b.path, b);
  return { deletes, adds };
}
export function diff(
  before: Manifest,
  after: Manifest,
  hints: readonly RenameHint[] = [],
): readonly Change[] {
  const changes: Change[] = [];
  const { deletes, adds } = merge(before.members, after.members, changes);
  pair(deletes, adds, hints, changes);
  for (const member of deletes.values())
    changes.push({ kind: "delete", before: member, after: null, match: null });
  for (const member of adds.values())
    changes.push({ kind: "add", before: null, after: member, match: null });
  return Object.freeze(changes.sort(order).map((change) => Object.freeze(change)));
}
