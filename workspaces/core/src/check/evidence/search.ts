import { Effect, Schema as S } from "effect";
import { fingerprint, Path, type Snapshot } from "../../snapshot/index.ts";
import { Side } from "../../contracts/index.ts";
import { problem, type CheckError } from "./check-errors.ts";

export const searchVersion = "frozen/1";
const pattern = S.NonEmptyString.check(S.isMaxLength(256));
export const SearchSpec = S.Struct({
  side: Side,
  term: S.optionalKey(pattern),
  terms: S.optionalKey(S.NonEmptyArray(pattern).check(S.isMaxLength(32))),
  // Stored evidence binds one primary term and the remaining literals to the same search.
  alternatives: S.optionalKey(S.NonEmptyArray(pattern).check(S.isMaxLength(31))),
  mode: S.optionalKey(S.Literals(["literal", "regex", "glob"])),
  scope: S.optionalKey(Path),
  glob: S.optionalKey(pattern),
  context: S.optionalKey(S.Natural.check(S.isLessThanOrEqualTo(5))),
}).check(
  S.makeFilter(({ term, terms, alternatives, mode }) => {
    if ((term === undefined) === (terms === undefined)) return false;
    if (terms && alternatives) return false;
    return (!terms && !alternatives) || (mode ?? "literal") === "literal";
  }),
);
export type SearchSpec = typeof SearchSpec.Type;
type Match = { start: number; end: number };
export type Matcher = (text: string) => Iterable<Match>;

export function searchDomain(snapshot: Snapshot, spec: SearchSpec) {
  const { scope, glob, mode, term } = spec;
  const filter = glob && new Bun.Glob(glob);
  const listing = mode === "glob" && term && new Bun.Glob(term);
  return snapshot.manifest.members
    .filter(
      ({ path }) =>
        (!scope || path === scope || path.startsWith(scope + "/")) &&
        (!filter || filter.match(path)) &&
        (!listing || listing.match(path)),
    )
    .toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function* literal(text: string, term: string) {
  for (let pos = text.indexOf(term); pos >= 0; pos = text.indexOf(term, pos + term.length))
    yield { start: pos, end: pos + term.length };
}

function* alternatives(text: string, terms: readonly string[]) {
  const positions = terms.map((term) => text.indexOf(term));
  for (;;) {
    let start = Infinity;
    let end = 0;
    for (const [i, term] of terms.entries()) {
      const pos = positions[i] ?? -1;
      if (pos < 0 || pos > start) continue;
      if (pos < start) end = 0;
      start = pos;
      end = Math.max(end, pos + term.length);
    }
    if (start === Infinity) return;
    yield { start, end };
    for (const [i, term] of terms.entries())
      if (positions[i] === start) positions[i] = text.indexOf(term, start + term.length);
  }
}

type Atom = { test: RegExp; repeat: string };
function atomEnd(pattern: string, at: number) {
  if (pattern[at] === "[") {
    let i = at + 1;
    for (; i < pattern.length; i++) {
      if (pattern[i] === "]") return i + 1;
      if (pattern[i] === "\\") i++;
    }
    return -1;
  }
  if (pattern[at] === "\\") {
    if (!/^[dDsSwWtnr\\.^$|?*+()[\]{}/-]$/u.test(pattern.charAt(at + 1))) return -1;
    return at + 2;
  }
  if (/[(){}|?*+^$\]]/u.test(pattern.charAt(at))) return -1;
  return at + ((pattern.codePointAt(at) ?? 0) > 65535 ? 2 : 1);
}
const compile = Effect.fnUntraced(function* (pattern: string) {
  const atoms: Atom[] = [];
  let at = Number(pattern.startsWith("^"));
  while (at < pattern.length) {
    if (at === pattern.length - 1 && pattern[at] === "$") break;
    const end = atomEnd(pattern, at);
    if (end < 0 || atoms.length >= 64)
      return yield* problem(
        "Unsupported regex syntax or length. Use terms for literal alternatives.",
      );
    const value = pattern.slice(at, end);
    const test = yield* Effect.try({
      try: () => new RegExp(value, "u"),
      catch: () => problem("Invalid regex atom"),
    });
    const repeat = /[?*+]/u.test(pattern.charAt(end)) ? pattern.charAt(end) : "";
    atoms.push({ test, repeat });
    at = end + repeat.length;
  }
  return { atoms, first: pattern.startsWith("^"), last: at < pattern.length };
});
type Program = Effect.Success<ReturnType<typeof compile>>;

// Each cell holds the furthest end reachable by this suffix of the pattern.
// A user pattern never reaches the host regex engine as a sequence or repetition.
function advance(atom: Atom, ch: string, next: Int32Array, i: number) {
  if (!ch || !atom.test.test(ch)) return -1;
  const end = next[i + 1] ?? -1;
  return atom.repeat === "*" || atom.repeat === "+" ? Math.max(end, next[i] ?? -1) : end;
}
function step(atoms: Atom[], ch: string, row: Int32Array, next: Int32Array) {
  for (let i = atoms.length - 1; i >= 0; i--) {
    const atom = atoms[i];
    if (!atom) continue;
    const skip = atom.repeat === "*" || atom.repeat === "?" ? (row[i + 1] ?? -1) : -1;
    row[i] = Math.max(skip, advance(atom, ch, next, i));
  }
}
function lineEnd(text: string, i: number, last: boolean) {
  return !last || i === text.length || text[i] === "\n" || text.startsWith("\r\n", i) ? i : -1;
}
function* regex(text: string, { atoms, first, last }: Program) {
  const ends = new Int32Array(text.length + 1).fill(-1);
  let row = new Int32Array(atoms.length + 1);
  let next = new Int32Array(row.length).fill(-1);
  for (let i = text.length; i >= 0; i--) {
    if (/[\uDC00-\uDFFF]/u.test(text.charAt(i))) continue;
    row[atoms.length] = lineEnd(text, i, last);
    const code = text.codePointAt(i);
    step(atoms, code === undefined ? "" : String.fromCodePoint(code), row, next);
    if (!first || !i || text[i - 1] === "\n") ends[i] = row[0] ?? -1;
    [row, next] = [next, row];
  }
  yield* matches(ends);
}
function* matches(ends: Int32Array) {
  for (let start = 0; start < ends.length;) {
    const end = ends[start] ?? -1;
    if (end >= start) yield { start, end };
    start = Math.max(start + 1, end);
  }
}
export const matcher = Effect.fnUntraced(function* (
  spec: SearchSpec,
): Effect.fn.Return<Matcher, CheckError> {
  if (!S.is(SearchSpec)(spec)) return yield* problem("Invalid search");
  const [term, ...rest] = spec.terms ?? [spec.term, ...(spec.alternatives ?? [])];
  if (!term || !term.isWellFormed()) return yield* problem("Invalid search");
  if (rest.length) {
    const terms = [...new Set([term, ...rest])];
    if (terms.some((t) => !t.isWellFormed() || !t.trim())) return yield* problem("Invalid literal");
    return (text) => alternatives(text, terms);
  }
  if (spec.mode === "glob") return () => [];
  if (spec.mode !== "regex") return (text) => literal(text, term);
  const program = yield* compile(term);
  return (text) => regex(text, program);
});

export const prepareSearch = Effect.fnUntraced(function* ({
  snapshot,
  spec,
}: {
  snapshot: Snapshot;
  spec: SearchSpec;
}) {
  const find = yield* matcher(spec);
  return {
    key: fingerprint([searchVersion, snapshot.id, spec]),
    find,
    domain: () => searchDomain(snapshot, spec),
  };
});

// Matching files bind their full bytes, including context and hits outside the delivered page.
// If the frozen scanner could have stopped early, bind every member instead.
const matchedFiles = Effect.fnUntraced(function* ({
  snapshot,
  spec,
}: {
  snapshot: Snapshot;
  spec: SearchSpec;
}) {
  const members = searchDomain(snapshot, spec);
  const find = yield* matcher(spec);
  let remaining = 16 * 1024 * 1024;
  const hits = [];
  const decoder = new TextDecoder("utf8", { fatal: true, ignoreBOM: true });
  for (const member of members) {
    const { entry, lane } = member;
    if (!entry || lane === "generated" || entry.mode === "symlink") return null;
    const bytes = yield* snapshot.bytes(entry.hash);
    remaining -= bytes.length;
    if (remaining < 0 || bytes.length > 1048576 || bytes.includes(0)) return null;
    const text = yield* Effect.try(() => decoder.decode(bytes));
    if (!find(text)[Symbol.iterator]().next().done) hits.push(member);
  }
  return fingerprint([searchVersion, "matches", hits]);
});

const searches = new WeakMap<Snapshot, Map<string, Effect.Effect<string | null>>>();
export const searchProof = Effect.fnUntraced(function* (input: {
  snapshot: Snapshot;
  spec: SearchSpec;
}) {
  const cache = searches.getOrInsertComputed(input.snapshot, () => new Map());
  const key = fingerprint(input.spec);
  const hit = cache.get(key);
  if (hit) return yield* hit;
  const scan = yield* Effect.cached(
    matchedFiles(input).pipe(Effect.catch(() => Effect.succeed(null))),
  );
  return yield* cache.getOrInsert(key, scan);
});
