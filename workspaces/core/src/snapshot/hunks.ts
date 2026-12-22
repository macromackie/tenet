import { Effect, Schema } from "effect";
import { fingerprint, hashBytes, type Digest } from "./digest.ts";
import { type SnapshotError, SnapshotInvalidError, SnapshotMissingBlobError } from "./errors.ts";
import type { Change, Member, Revision, SideBytes } from "./model.ts";

const Line = Schema.Struct({
  op: Schema.Literals([" ", "+", "-"]),
  old: Schema.NullOr(Schema.Number),
  new: Schema.NullOr(Schema.Number),
  text: Schema.String,
  eol: Schema.Literals(["lf", "crlf", "cr", "none"]),
});
type Line = typeof Line.Type;
export const DiffPage = Schema.Struct({
  kind: Schema.Literals(["text", "binary", "missing"]),
  lines: Schema.Array(Line),
  next: Schema.NullOr(Schema.String),
  gaps: Schema.Array(Schema.String),
});
export type DiffPage = typeof DiffPage.Type;

const load = Effect.fnUntraced(function* (member: Member | null, read: SideBytes) {
  if (!member?.entry) return "";
  const bytes = yield* read(member.entry.hash);
  if (hashBytes(bytes) !== member.entry.hash)
    return yield* new SnapshotMissingBlobError({ message: "Corrupt object for " + member.path });
  if (bytes.includes(0)) return null;
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: () => null,
  }).pipe(Effect.catch(() => Effect.succeed(null)));
});

function split(s: string) {
  return s.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/gu) ?? [];
}
type Cursor = { oldIndex: number; newIndex: number };
type Sides = { oldLines: string[]; newLines: string[] };
const maxCells = 1_000_000;

function line({ raw, op, oldIndex, newIndex }: Cursor & { raw: string; op: Line["op"] }): Line {
  const ending = /(\r\n|\r|\n)$/u.exec(raw)?.[0] ?? "";
  const eol = ending === "\r\n" ? "crlf" : ending === "\n" ? "lf" : ending ? "cr" : "none";
  return {
    op,
    old: op === "+" ? null : oldIndex + 1,
    new: op === "-" ? null : newIndex + 1,
    text: raw.slice(0, raw.length - ending.length),
    eol,
  };
}

function window({ oldLines, newLines }: Sides) {
  let start = 0;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (start < oldEnd && start < newEnd && oldLines[start] === newLines[start]) start++;
  if (start === oldEnd && start === newEnd) return null;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const size = (oldEnd - start + 1) * (newEnd - start + 1);
  return { start, oldEnd, newEnd, size };
}

type Window = NonNullable<ReturnType<typeof window>>;

// Outside the LCS bound, prefer deletions on every tie to emit an exact replacement.
function table({ oldLines, newLines, start, oldEnd, newEnd, size }: Sides & Window) {
  if (size > maxCells || start === oldEnd || start === newEnd) return () => 0;
  const width = newEnd - start + 1;
  const cells = new Uint32Array(size);
  const at = ({ oldIndex, newIndex }: Cursor) =>
    cells[(oldIndex - start) * width + newIndex - start] ?? 0;
  for (let oldIndex = oldEnd - 1; oldIndex >= start; oldIndex--) {
    for (let newIndex = newEnd - 1; newIndex >= start; newIndex--) {
      const index = (oldIndex - start) * width + newIndex - start;
      cells[index] =
        oldLines[oldIndex] === newLines[newIndex]
          ? 1 + (cells[index + width + 1] ?? 0)
          : Math.max(cells[index + width] ?? 0, cells[index + 1] ?? 0);
    }
  }
  return at;
}

// In a replacement, only lines absent from the old window are safe annotations.
function replacedLines(lines: string[], span: Window) {
  return span.size > maxCells ? new Set(lines.slice(span.start, span.oldEnd)) : null;
}

function changes(sides: Sides, markers: Line[]) {
  const span = window(sides);
  if (!span) return computed("text", markers);
  const { oldLines, newLines } = sides;
  const { start, oldEnd, newEnd } = span;
  const length = table({ ...sides, ...span });
  const old = replacedLines(oldLines, span);
  const additions: Line[] = [];
  const result: Line[] = [];
  let added = 0,
    deleted = 0;
  let oldIndex = Math.max(0, start - 3);
  let newIndex = oldIndex;
  function emit(op: Line["op"]) {
    const raw = (op === "+" ? newLines[newIndex] : oldLines[oldIndex]) ?? "";
    const item = line({ raw, op, oldIndex, newIndex });
    result.push(item);
    if (op === "+") {
      added++;
      if (!old?.has(raw)) additions.push(item);
    }
    if (op === "-") deleted++;
    if (op !== "+") oldIndex++;
    if (op !== "-") newIndex++;
  }

  while (oldIndex < start) emit(" ");
  while (oldIndex < oldEnd || newIndex < newEnd) {
    if (oldIndex === oldEnd) emit("+");
    else if (newIndex === newEnd) emit("-");
    else if (oldLines[oldIndex] === newLines[newIndex]) emit(" ");
    else {
      const afterDeletion = length({ oldIndex: oldIndex + 1, newIndex });
      const afterInsertion = length({ oldIndex, newIndex: newIndex + 1 });
      emit(afterDeletion >= afterInsertion ? "-" : "+");
    }
  }
  const contextEnd = Math.min(oldEnd + 3, oldLines.length);
  while (oldIndex < contextEnd) emit(" ");
  const lines = result.filter(
    ({ op }, index) =>
      op !== " " || result.slice(Math.max(0, index - 3), index + 4).some((item) => item.op !== " "),
  );
  lines.unshift(...markers);
  return computed("text", lines, additions, { added, deleted });
}

function mode(change: Change): Line[] {
  const before = change.before?.entry?.mode,
    after = change.after?.entry?.mode;
  if (!before || !after || before === after) return [];
  return [{ op: " ", old: null, new: null, text: "mode " + before + " → " + after, eol: "none" }];
}

function computed(
  kind: DiffPage["kind"],
  lines: Line[],
  additions: Line[] = [],
  counts = { added: 0, deleted: 0 },
  gaps: string[] = [],
) {
  for (const item of lines) Object.freeze(item);
  let digest: Digest | undefined;
  return Object.freeze({
    kind,
    lines: Object.freeze(lines),
    additions: Object.freeze(additions),
    counts: kind === "text" ? Object.freeze(counts) : Object.freeze({ added: null, deleted: null }),
    gaps: Object.freeze(gaps),
    get digest() {
      return (digest ??= fingerprint(lines));
    },
  });
}

const build = Effect.fnUntraced(function* (change: Change, read: SideBytes) {
  const [left, right] = yield* Effect.all([
    load(change.before, read),
    load(change.after, read),
  ]).pipe(Effect.catch((error) => Effect.succeed<readonly [string]>([error.message])));
  if (right === undefined)
    return computed("missing", [], [], undefined, [left ?? "Missing object"]);
  if (left === null || right === null) return computed("binary", mode(change));
  return changes({ oldLines: split(left), newLines: split(right) }, mode(change));
});

const version = "hunks/2";
type Task = ReturnType<typeof build>;
type Comparison = { revision: Revision; history?: Digest };
type Memo = Map<Digest, { task: Task; weight: number }>;
const runs = new WeakMap<object, Memo>();

function identity(change: Change, comparison?: Comparison) {
  if (!comparison) return fingerprint([version, change]);
  const { revision, history } = comparison;
  return fingerprint([version, history ?? null, revision.base.id, revision.head.id, change]);
}

// Keep the most recent pair even if it alone exceeds the retention budget.
function trim(cache: Memo) {
  let total = 0;
  for (const item of cache.values()) total += item.weight;
  for (const [key, item] of cache) {
    if (cache.size <= 1 || (cache.size <= 64 && total <= 48 * 1024 * 1024)) break;
    cache.delete(key);
    total -= item.weight;
  }
}

const compute = Effect.fn("tenet.snapshot.diff")(function* (
  change: Change,
  read: SideBytes,
  comparison?: Comparison,
) {
  const cache = runs.getOrInsertComputed(comparison?.revision ?? read, () => new Map());
  const key = identity(change, comparison);
  const hit = cache.get(key);
  if (hit) return yield* hit.task;

  const task = yield* Effect.cached(build(change, read));
  const entry = cache.getOrInsert(key, { task, weight: 0 });
  function discard() {
    if (cache.get(key) === entry) cache.delete(key);
  }
  const value = yield* entry.task.pipe(Effect.onInterrupt(() => Effect.sync(discard)));
  if (value.kind === "missing") discard();
  else {
    entry.weight = value.lines.reduce((sum, item) => sum + 96 + 2 * item.text.length, 0);
    trim(cache);
  }
  return value;
});

const pageSize = 200;
function offset(cursor: string | null | { added: true }, token: (start: number) => string) {
  if (typeof cursor !== "string") return 0;
  const start = Number(cursor.split(".")[0]);
  if (!Number.isSafeInteger(start) || start <= 0 || start % pageSize || cursor !== token(start))
    return null;
  return start;
}
const page = Effect.fn("tenet.snapshot.hunks")(function* (
  change: Change,
  read: SideBytes,
  cursor: string | null | { added: true },
): Effect.fn.Return<DiffPage, SnapshotError> {
  const token = (offset: number) => offset + "." + fingerprint([version, change, offset]);
  const start = offset(cursor, token);
  if (start === null) return yield* new SnapshotInvalidError({ message: "Invalid diff cursor" });
  const { kind, lines, gaps, additions } = yield* compute(change, read);
  if (kind !== "text") return { kind, lines, gaps, next: null };
  if (cursor && typeof cursor === "object") return { kind, lines: additions, gaps, next: null };
  if (start >= Math.max(1, lines.length))
    return yield* new SnapshotInvalidError({ message: "Expired diff cursor" });
  const end = start + pageSize;
  return {
    kind,
    lines: lines.slice(start, end),
    next: end < lines.length ? token(end) : null,
    gaps,
  };
});

export const hunks = Object.assign(page, { compute });
