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
function line(raw: string, op: Line["op"], a: number, b: number): Line {
  const ending = /(\r\n|\r|\n)$/u.exec(raw)?.[0] ?? "";
  const eol = ending === "\r\n" ? "crlf" : ending === "\n" ? "lf" : ending ? "cr" : "none";
  return {
    op,
    old: op === "+" ? null : a + 1,
    new: op === "-" ? null : b + 1,
    text: raw.slice(0, raw.length - ending.length),
    eol,
  };
}

// Bound the LCS table. A large middle window becomes an exact replacement.
function table(a: readonly string[], b: readonly string[]) {
  const width = b.length + 1;
  const size = (a.length + 1) * width;
  if (size > 1_000_000 || !a.length || !b.length) return () => 0;
  const cells = new Uint32Array(size);
  const at = (i: number, j: number) => cells[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      cells[i * width + j] =
        a[i] === b[j] ? 1 + at(i + 1, j + 1) : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  return at;
}

function window(a: string[], b: string[]) {
  let i = 0,
    j = 0,
    n = a.length,
    m = b.length;
  while (i < n && j < m && a[i] === b[j]) {
    i++;
    j++;
  }
  if (i === n && j === m) return null;
  while (n > i && m > j && a[n - 1] === b[m - 1]) {
    n--;
    m--;
  }
  return { start: i, n, m };
}
function deleted(i: number, j: number, n: number, m: number, at: (i: number, j: number) => number) {
  return j === m || (i < n && at(i + 1, j) >= at(i, j + 1));
}
function same(a: string[], b: string[], i: number, j: number, n: number, m: number) {
  return i < n && j < m && a[i] === b[j];
}
function changes(a: string[], b: string[]) {
  const span = window(a, b);
  if (!span) return [];
  const { start, n, m } = span;
  let i = start,
    j = start;

  const length = table(a.slice(i, n), b.slice(j, m));
  const at = (x: number, y: number) => length(x - start, y - start);
  const left = (x: number) => a[x] ?? "";
  const right = (x: number) => b[x] ?? "";
  const result: Line[] = [];
  for (let k = Math.max(0, i - 3); k < i; k++) result.push(line(left(k), " ", k, k));
  while (i < n || j < m) {
    if (same(a, b, i, j, n, m)) {
      result.push(line(left(i), " ", i++, j++));
    } else if (deleted(i, j, n, m, at)) {
      result.push(line(left(i), "-", i++, j));
    } else result.push(line(right(j), "+", i, j++));
  }
  for (let k = 0; k < 3 && i < a.length; k++) result.push(line(left(i), " ", i++, j++));
  return result.filter(
    ({ op }, k) => op !== " " || result.slice(Math.max(0, k - 3), k + 4).some((l) => l.op !== " "),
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
function additions({ a, b }: { a: string[]; b: string[] }) {
  const span = window(a, b);
  if (!span) return [];
  const { start, n, m } = span;
  if ((n - start + 1) * (m - start + 1) <= 1_000_000)
    return changes(a, b).filter((l) => l.op === "+");
  const old = new Set(a.slice(start, n));
  const added: Line[] = [];
  for (const [index, raw] of b.slice(start, m).entries())
    if (!old.has(raw)) added.push(line(raw, "+", 0, start + index));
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
  if (cursor && typeof cursor === "object")
    return {
      kind: "text",
      lines: additions({ a: split(left), b: split(right) }),
      next: null,
      gaps: [],
    };
  const all = changes(split(left), split(right));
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
