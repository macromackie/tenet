import { Effect, Schema } from "effect";
import { fingerprint, hashBytes } from "./digest.ts";
import { type SnapshotError, SnapshotInvalidError, SnapshotMissingBlobError } from "./errors.ts";
import type { Change, Member, SideBytes } from "./model.ts";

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

function changes(sides: Sides) {
  const span = window(sides);
  if (!span) return [];
  const { oldLines, newLines } = sides;
  const { start, oldEnd, newEnd } = span;
  const length = table({ ...sides, ...span });
  const result: Line[] = [];
  let oldIndex = Math.max(0, start - 3);
  let newIndex = oldIndex;
  function emit(op: Line["op"]) {
    const raw = op === "+" ? newLines[newIndex] : oldLines[oldIndex];
    result.push(line({ raw: raw ?? "", op, oldIndex, newIndex }));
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
  return result.filter(
    ({ op }, index) =>
      op !== " " || result.slice(Math.max(0, index - 3), index + 4).some((item) => item.op !== " "),
  );
}

function mode(change: Change): Line[] {
  const before = change.before?.entry?.mode,
    after = change.after?.entry?.mode;
  if (!before || !after || before === after) return [];
  return [{ op: " ", old: null, new: null, text: "mode " + before + " → " + after, eol: "none" }];
}
// A bounded LCS can emit a replacement for a large window. Only lines absent
// from the old window are safe annotation coordinates in that fallback.
function additions(sides: Sides) {
  const span = window(sides);
  if (!span) return [];
  const { start, oldEnd, newEnd, size } = span;
  if (size <= maxCells) return changes(sides).filter((item) => item.op === "+");
  const old = new Set(sides.oldLines.slice(start, oldEnd));
  const added: Line[] = [];
  for (const [index, raw] of sides.newLines.slice(start, newEnd).entries())
    if (!old.has(raw)) added.push(line({ raw, op: "+", oldIndex: 0, newIndex: start + index }));
  return added;
}

const pageSize = 200;
function offset(cursor: string | null | { added: true }, token: (start: number) => string) {
  if (typeof cursor !== "string") return 0;
  const start = Number(cursor.split(".")[0]);
  if (!Number.isSafeInteger(start) || start <= 0 || start % pageSize || cursor !== token(start))
    return null;
  return start;
}
export const hunks = Effect.fn("tenet.snapshot.hunks")(function* (
  change: Change,
  read: SideBytes,
  cursor: string | null | { added: true },
): Effect.fn.Return<DiffPage, SnapshotError> {
  const token = (offset: number) => offset + "." + fingerprint(["hunks/2", change, offset]);
  const start = offset(cursor, token);
  if (start === null) return yield* new SnapshotInvalidError({ message: "Invalid diff cursor" });
  const [left, right] = yield* Effect.all([
    load(change.before, read),
    load(change.after, read),
  ]).pipe(Effect.catch((error) => Effect.succeed<readonly [string]>([error.message])));
  if (right === undefined)
    return { kind: "missing", lines: [], next: null, gaps: [left ?? "Missing object"] };
  if (left === null || right === null)
    return { kind: "binary", lines: mode(change), next: null, gaps: [] };
  const sides = { oldLines: split(left), newLines: split(right) };
  if (cursor && typeof cursor === "object")
    return {
      kind: "text",
      lines: additions(sides),
      next: null,
      gaps: [],
    };
  const all = changes(sides);
  all.unshift(...mode(change));
  if (start >= Math.max(1, all.length))
    return yield* new SnapshotInvalidError({ message: "Expired diff cursor" });
  const end = start + pageSize;
  return {
    kind: "text",
    lines: all.slice(start, end),
    next: end < all.length ? token(end) : null,
    gaps: [],
  };
});
