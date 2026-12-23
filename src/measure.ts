// Three numbers about a change: its size, how much of it was copied, and how surprising the rest is in this repository.
import { extname } from "node:path";
import { type Frozen, type Line, nearest, open, type Snapshot } from "./git.ts";

export type Measure = {
  added: number;
  removed: number;
  /** New lines that repeat code found elsewhere. */
  copied: number;
  /** Choices the next token seems to have, on average, in the new code that was not copied. */
  perplexity?: number;
  /** The same number for the code that was already here. */
  usual?: number;
  copies: Copy[];
  surprising: Line[];
  /** Names that these changed files stopped using, each with the few lines that still mention it. */
  leftovers: Hint[];
};

/** Something to see: the changed files it is about, what it is, and the lines to look at because of it. */
export type Hint = { paths: string[]; what: string; lines: Line[] };
/** How many lines from here on are the same as those at `of`, which is a path and a line. */
type Copy = { path: string; line: number; lines: number; of: string };
type Token = { text: string; line: number };

/** Files whose words are prose or data. Everything else that is text counts as code. */
const NOT_CODE =
  /(^|\/)[^/.]+$|\.(md|mdx|txt|json|jsonc|jsonl|ya?ml|toml|lock|sum|csv|tsv|xml|svg|html|map|snap|patch|diff|log|pem|env)$|\.min\./i;
/** Reading more than this would slow the check. The files nearest the change are read first. */
const MAX_CHARACTERS = 6_000_000;
/** Files to read before looking whether that is enough. */
const AT_ONCE = 4_000;
const MAX_FILE = 200_000;
const COPY_TOKENS = 40;
const USUAL_FILES = 40;
const SURPRISING_LINES = 12;
const MIN_LINE_TOKENS = 4;
/** A name in more places than this is still in use. */
const FEW_PLACES = 3;
/** Names that someone made up: loan_limit, loanLimit or loan-limit, and not a plain word. */
const MADE_UP = /\b[A-Za-z]\w*(?:[a-z][A-Z]|_|[a-z]-[a-z])[\w-]*\w\b/g;

/** Measures on a thread of its own, so that the reviewers can be asked meanwhile. */
export function measureBeside(frozen: Frozen): Promise<Measure> {
  const { promise, resolve, reject } = Promise.withResolvers<Measure>();
  const worker = new Worker(import.meta.url);
  worker.onmessage = ({ data }) => resolve(data as Measure);
  worker.onerror = ({ message }) => reject(new Error(message));
  worker.postMessage(frozen);
  return promise.finally(() => worker.terminate());
}
if (!Bun.isMainThread)
  addEventListener("message", ({ data }: MessageEvent<Frozen>) => postMessage(measure(open(data))));

export function measure(
  snapshot: Pick<Snapshot, "paths" | "changes" | "read" | "readAll" | "diffs" | "mentions">,
): Measure {
  const { changes } = snapshot;
  const changed = snapshot.diffs(0);
  const sum = (key: "added" | "removed") => changes.reduce((total, change) => total + change[key], 0);
  const result: Measure = {
    added: sum("added"),
    removed: sum("removed"),
    copied: 0,
    copies: [],
    surprising: [],
    leftovers: findLeftovers(changed, snapshot),
  };
  const written = changes.filter(({ path, added }) => added > 0 && !NOT_CODE.test(path));
  if (!written.length) return result;

  const files = new Map<string, Token[]>();
  const kinds = new Set(written.map(({ path }) => extname(path)));
  const near = nearest(snapshot.paths, written).filter(
    (path) => !NOT_CODE.test(path) && kinds.has(extname(path)),
  );
  let characters = 0;
  for (let at = 0; at < near.length && characters < MAX_CHARACTERS; at += AT_ONCE)
    for (const [path, text] of snapshot.readAll(near.slice(at, at + AT_ONCE))) {
      if (text.length > MAX_FILE || (characters += text.length) > MAX_CHARACTERS) continue;
      files.set(path, tokens(text));
    }
  const added = new Map(written.map(({ path }) => [path, addedLines(changed.get(path) ?? "")]));
  const copied = findCopies(files, added);
  result.copies = copied.runs;
  result.copied = copied.runs.reduce((sum, { lines }) => sum + lines, 0);

  const model = new RepositoryModel();
  for (const list of files.values()) model.learn(list);
  /** Surprise in one file, judged by all the others. */
  const surprise = (path: string, list: Token[], keep: (line: number) => boolean) => {
    model.forget(list);
    const bits = model.bits(list);
    model.learn(list);
    const lines = Map.groupBy(
      list.map(({ line }, at) => ({ line, bits: bits[at] ?? 0 })).filter(({ line }) => keep(line)),
      ({ line }) => line,
    );
    return [...lines].map(([line, all]) => ({ path, line, tokens: all.length, bits: total(all) }));
  };
  // The files of the change count too, without their new lines. In a small repository they are most of the code.
  const step = Math.ceil(files.size / USUAL_FILES);
  const sample = [...files].filter((_file, at) => at % step === 0);
  const before = sample.flatMap(([path, list]) =>
    surprise(path, list, (line) => !added.get(path)?.has(line)),
  );
  // The first script in a repository of Rust would surprise only by being a script, so a new kind of file is left out.
  const known = new Set(before.map(({ path }) => extname(path)));
  const fresh = [...added]
    .filter(([path]) => known.has(extname(path)))
    .flatMap(([path, lines]) =>
      surprise(path, files.get(path) ?? [], (line) => lines.has(line) && !copied.has(path, line)),
    );
  if (fresh.length) Object.assign(result, { perplexity: perplexity(fresh), usual: perplexity(before) });
  result.surprising = mostSurprising(fresh, before, snapshot);
  return result;
}

function findLeftovers(
  changed: Map<string, string>,
  { mentions }: Pick<Snapshot, "mentions">,
): Measure["leftovers"] {
  const patches = [...changed];
  const names = (patch: string, sign: string) =>
    patch.split("\n").flatMap((line) => (line.startsWith(sign) ? (line.match(MADE_UP) ?? []) : []));
  const added = new Set(patches.flatMap(([, patch]) => names(patch, "+")));
  const gone = new Map<string, Set<string>>();
  for (const [path, patch] of patches)
    for (const name of names(patch, "-"))
      if (!added.has(name)) gone.getOrInsertComputed(name, () => new Set()).add(path);
  const left = new Map<string, Line[]>();
  for (const line of mentions([...gone.keys()]))
    for (const name of new Set(line.code.match(MADE_UP)))
      if (gone.has(name)) left.getOrInsertComputed(name, () => []).push(line);
  return [...left]
    .filter(([, lines]) => lines.length <= FEW_PLACES)
    .toSorted(([, a], [, b]) => a.length - b.length)
    .map(([name, lines]) => ({ paths: [...gone.get(name)!], what: name, lines }));
}

type Rated = { path: string; line: number; tokens: number; bits: number };
const total = (list: { bits: number }[]) => list.reduce((sum, { bits }) => sum + bits, 0);
const perplexity = (all: Rated[]) => 2 ** (total(all) / all.reduce((sum, { tokens }) => sum + tokens, 0));

/** New lines more surprising than 19 in 20 of the lines already here in files of the same kind. */
function mostSurprising(fresh: Rated[], before: Rated[], { read }: Pick<Snapshot, "read">): Line[] {
  const rate = ({ bits, tokens }: Rated) => bits / tokens;
  const long = (list: Rated[]) => list.filter((line) => line.tokens >= MIN_LINE_TOKENS);
  const limits = new Map(
    [...Map.groupBy(long(before), ({ path }) => extname(path))].map(([kind, lines]) => {
      const rates = lines.map(rate).toSorted((a, b) => a - b);
      return [kind, rates[Math.floor(rates.length * 0.95)] ?? Number.POSITIVE_INFINITY];
    }),
  );
  return long(fresh)
    .filter((line) => rate(line) > (limits.get(extname(line.path)) ?? Number.POSITIVE_INFINITY))
    .toSorted((a, b) => rate(b) - rate(a))
    .slice(0, SURPRISING_LINES)
    .map(({ path, line }) => ({ path, line, code: read(path)?.split("\n")[line - 1] ?? "" }));
}

function addedLines(patch: string): Set<number> {
  const lines = new Set<number>();
  for (const [, start, count] of patch.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm))
    for (let at = 0; at < Number(count ?? 1); at++) lines.add(Number(start) + at);
  return lines;
}

const COMMENT = /^(\/\/|\/\*|# |-- )/;
const LEXER =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?<=^|\s)(?:# |-- )[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+|=>|[=!]==?|&&|\|\||\?\?|\?\.|\.\.\.|[^\s\w]|\n/g;
/** Text for people, or data. Its words say nothing about how the code is written. */
const PROSE = /^["'].*\s.*["']$|^.{40,}$/;

/** Words split where their case changes, numbers and punctuation. Comments and spacing are left out. */
function tokens(text: string): Token[] {
  const list: Token[] = [];
  let line = 1;
  for (const [match] of text.matchAll(LEXER)) {
    if (match === "\n") line++;
    else if (COMMENT.test(match)) line += match.split("\n").length - 1;
    else if (PROSE.test(match)) list.push({ text: '"text"', line });
    else if (match.length > 1 && /^["']/.test(match))
      for (const word of words(match)) list.push({ text: word, line });
    else list.push({ text: match, line });
  }
  return list;
}

const words = (quoted: string) => quoted.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+|[^\w]/g) ?? [];

/** Runs of COPY_TOKENS or more that also occur somewhere else. Moved code occurs once, so it is not a copy. */
function findCopies(files: Map<string, Token[]>, added: Map<string, Set<number>>) {
  const wanted = new Map<number, { path: string; at: number; of?: string }[]>();
  for (const [path, lines] of added) {
    const list = files.get(path) ?? [];
    const lastOld: number[] = list.map(({ line }) => (lines.has(line) ? -1 : 0));
    for (let at = 0; at < list.length; at++) lastOld[at] = lastOld[at] === 0 ? at : (lastOld[at - 1] ?? -1);
    eachWindow(list, (hash, at) => {
      if (lastOld[at + COPY_TOKENS - 1]! >= at) return; // some of it was already here
      wanted.getOrInsertComputed(hash, () => []).push({ path, at });
    });
  }
  const places = [...wanted.values()].flat();
  for (const [path, list] of files)
    eachWindow(list, (hash, at) => {
      const same = wanted.get(hash);
      if (!same) return;
      for (const place of same) {
        const elsewhere = place.path !== path || Math.abs(place.at - at) >= COPY_TOKENS;
        if (elsewhere) place.of = `${path}:${list[at]!.line}`;
      }
      // One origin is enough. In a long table of equal rows, looking on would take minutes.
      const left = same.filter(({ of }) => !of);
      wanted.set(hash, left);
    });

  const origins = new Map<string, Map<number, string>>();
  for (const { path, at, of } of places) {
    if (!of) continue;
    const lines = origins.getOrInsertComputed(path, () => new Map());
    for (const { line } of files.get(path)!.slice(at, at + COPY_TOKENS))
      if (added.get(path)!.has(line)) lines.getOrInsert(line, of);
  }
  const runs: Copy[] = [];
  for (const [path, lines] of origins)
    for (const [line, of] of [...lines].toSorted(([a], [b]) => a - b)) {
      const last = runs.at(-1);
      if (last?.path === path && line <= last.line + last.lines + 1) last.lines = line - last.line + 1;
      else runs.push({ path, line, lines: 1, of });
    }
  return { runs, has: (path: string, line: number) => origins.get(path)?.has(line) ?? false };
}

const mix = (seed: number, value: number) => Math.imul(seed ^ value, 0x9e3779b1) ^ (seed >>> 13);

const wordNumbers = new Map<string, number>();
const numberOf = (word: string) => wordNumbers.getOrInsertComputed(word, () => wordNumbers.size + 1);

/** Calls `visit` with a hash of every COPY_TOKENS tokens in a row and where they start. */
function eachWindow(list: Token[], visit: (hash: number, at: number) => void) {
  const base = 0x01000193;
  let leaving = 1;
  for (let at = 0; at < COPY_TOKENS; at++) leaving = Math.imul(leaving, base);
  let hash = 0;
  for (let at = 0; at < list.length; at++) {
    hash = (Math.imul(hash, base) + mix(7, numberOf(list[at]!.text))) | 0;
    const start = at - COPY_TOKENS;
    if (start >= 0) hash = (hash - Math.imul(leaving, mix(7, numberOf(list[start]!.text)))) | 0;
    if (start >= -1) visit(hash, start + 1);
  }
}

/**
 * Predicts each token from up to three before it, using only counts from this repository (Witten-Bell smoothing).
 * Counts share one hashed table each. Two sequences landing on one slot is rare and only blurs the estimate.
 */
class RepositoryModel {
  static CONTEXT = 3;
  static SLOTS = 2 ** 23;
  readonly #seen = new Uint32Array(RepositoryModel.SLOTS);
  readonly #total = new Uint32Array(RepositoryModel.SLOTS);
  readonly #kinds = new Uint32Array(RepositoryModel.SLOTS);
  readonly #slot = (hash: number) => (hash >>> 0) % RepositoryModel.SLOTS;

  learn = (list: Token[]) => this.#count(list, 1);
  forget = (list: Token[]) => this.#count(list, -1);

  #count(list: Token[], by: 1 | -1) {
    const ids = list.map(({ text }) => numberOf(text));
    this.#eachContext(ids, (seen, context) => {
      if (by === 1 && this.#seen[seen] === 0) this.#kinds[context]!++;
      this.#seen[seen]! += by;
      this.#total[context]! += by;
      if (by === -1 && this.#seen[seen] === 0) this.#kinds[context]!--;
    });
  }

  /** How surprising each token is, in bits. */
  bits(list: Token[]): number[] {
    const ids = list.map(({ text }) => numberOf(text));
    const chance = Array.from(ids, () => 1 / (4 * wordNumbers.size));
    this.#eachContext(ids, (seen, context, at) => {
      const times = this.#total[context]!;
      if (!times) return;
      const kinds = Math.max(1, this.#kinds[context]!);
      chance[at] = (this.#seen[seen]! + kinds * chance[at]!) / (times + kinds);
    });
    return chance.map((value) => -Math.log2(value));
  }

  /** Visits the slots for each token after its 0, 1, 2 and 3 previous tokens, in that order. */
  #eachContext(ids: number[], visit: (seen: number, context: number, at: number) => void) {
    for (let at = 0; at < ids.length; at++) {
      let context = 7;
      for (let back = 0; back <= RepositoryModel.CONTEXT && back <= at; back++) {
        if (back) context = mix(context + back, ids[at - back]!);
        visit(this.#slot(mix(mix(context, ids[at]!), 77)), this.#slot(context), at);
      }
    }
  }
}
