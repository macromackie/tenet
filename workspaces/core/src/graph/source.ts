import { posix } from "node:path";
import { Effect } from "effect";
import type { Program } from "oxc-parser";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { CompilerOptions, metadata } from "./metadata.ts";
import { GraphDecodeError, GraphParseError } from "./errors.ts";
import type { ImportEdge, Language, Span, SymbolRef } from "./index.ts";
import { typescript } from "./typescript.ts";
import { python } from "./python.ts";
import { rust } from "./rust.ts";

export function within(root: string, file: string) {
  return root === "." || file === root || file.startsWith(root + "/");
}

export const sources = Effect.fnUntraced(function* (view: Snapshot, read: Reader, root = ".") {
  const files = yield* read.get(view.glob, "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,py,rs}");
  return files.filter((file) => within(root, file));
});

export const contents = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  path: string,
  gaps: string[],
) {
  const entry = yield* read.get(view.file, path);
  if (!entry) {
    gaps.push(path + ": file missing");
    return null;
  }
  if (entry.mode === "symlink") {
    gaps.push(path + ": unsupported symlink");
    return null;
  }
  const bytes = yield* view.bytes(entry.hash);
  if (bytes.includes(0)) {
    gaps.push(path + ": binary content");
    return null;
  }
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    catch: (cause) => new GraphDecodeError({ message: path + ": invalid UTF-8", cause }),
  }).pipe(
    Effect.catch((error) => {
      gaps.push(error.message);
      return Effect.succeed(null);
    }),
  );
});

export class Source {
  readonly starts = [0];
  readonly symbols: SymbolRef[] = [];
  readonly imports: ImportEdge[] = [];
  readonly effects = new Set<string>();
  readonly gaps: string[] = [];
  private readonly ranges: { start: number; end: number; name: string }[] = [];
  private readonly counts = new Map<string, number>();

  constructor(
    readonly path: string,
    readonly text: string,
  ) {
    for (const match of text.matchAll(/\r\n?|\n/gu))
      this.starts.push(match.index + match[0].length);
  }

  at(offset: number): Span {
    let low = 0,
      high = this.starts.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if ((this.starts[mid] ?? 0) <= offset) low = mid;
      else high = mid;
    }
    return { path: this.path, line: low + 1, column: offset - (this.starts[low] ?? 0) + 1 };
  }

  enclosing(offset: number) {
    const range = this.ranges.findLast((r) => r.start <= offset && offset < r.end);
    return range?.name ?? "<top>";
  }

  symbol(
    name: string,
    shape: string,
    exported: boolean,
    start: number,
    end: number,
    erased = false,
  ) {
    const at = this.at(start);
    const count = (this.counts.get(name) ?? 0) + 1;
    this.counts.set(name, count);
    const base =
      this.path + "#" + name.replaceAll("%", "%25").replaceAll("#", "%23").replaceAll(":", "%3A");
    const id = count === 1 ? base : base + ":" + count;
    const lines = this.at(Math.max(start, end - 1)).line - at.line + 1;
    if (/^(?:function|method|fn|class)$/u.test(shape)) this.ranges.push({ start, end, name });
    const symbol = {
      ...at,
      id,
      name,
      shape,
      exported,
      lines,
      erased: erased || /\.d\.[cm]?ts$/u.test(this.path),
    };
    this.symbols.push(symbol);
    return symbol;
  }

  edge(
    start: number,
    specifier: string,
    kind: ImportEdge["kind"] = "static",
    typeOnly = false,
    erased = false,
  ) {
    if (!specifier || !specifier.isWellFormed()) return this.gap(start, "invalid import specifier");
    const at = this.at(start);
    const id = this.path + "@" + at.line + ":" + at.column + ":" + this.imports.length;
    this.imports.push({ ...at, id, specifier, kind, typeOnly, erased, to: null, external: false });
    if (!erased) this.effect(specifier);
  }

  effect(name: string) {
    const module = name.replace(/^(?:node:|bun:)/u, "").split(/[./:]/u)[0];
    if (!module) return;
    for (const [effect, names] of Object.entries(indicators)) {
      if (names.includes(module)) this.effects.add(effect);
    }
  }

  gap(start: number, message: string) {
    const at = this.at(start);
    this.gaps.push(this.path + ":" + at.line + ":" + at.column + " " + message);
  }
}

const indicators = {
  fs: ["fs", "open", "pathlib", "File", "readFile", "writeFile"],
  process: ["process", "env", "os", "sys", "Deno"],
  network: [
    "fetch",
    "net",
    "http",
    "https",
    "axios",
    "requests",
    "socket",
    "urllib",
    "reqwest",
    "WebSocket",
  ],
  child_process: ["child_process", "subprocess", "Command", "spawn", "execFile"],
  sqlite: ["sqlite", "sqlite3", "better-sqlite3", "rusqlite"],
  eval: ["eval", "exec", "Function"],
};

function languageOf(path: string): Language | null {
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".rs")) return "rust";
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path)) return "typescript";
  return null;
}

const forcedModule = Effect.fnUntraced(function* (view: Snapshot, read: Reader, source: Source) {
  let dir = posix.dirname(source.path);
  while (true) {
    const path = posix.join(dir, "tsconfig.json");
    if (yield* read.get(view.exists, path)) {
      const text = yield* contents(view, read, path, source.gaps);
      if (text === null) return false;
      return yield* metadata(path, text, CompilerOptions).pipe(
        Effect.match({
          onSuccess: (config) => config.compilerOptions?.moduleDetection === "force",
          onFailure: () => {
            source.gaps.push(path + ": invalid configuration");
            return false;
          },
        }),
      );
    }
    if (dir === ".") return false;
    dir = posix.dirname(dir);
  }
});

const parseTypescript = Effect.fnUntraced(function* (view: Snapshot, read: Reader, source: Source) {
  const { program, globalScript } = yield* Effect.try({
    try: () => typescript(source),
    catch: (cause) => new GraphParseError({ message: source.path, cause }),
  });
  if (!globalScript || (yield* forcedModule(view, read, source))) return program;
  source.gaps.push(
    "Global script scope in " + source.path + " may participate without explicit imports",
  );
  return program;
});

export const parseFile = Effect.fnUntraced(function* (view: Snapshot, read: Reader, path: string) {
  const gaps: string[] = [];
  const text = yield* contents(view, read, path, gaps);
  if (text === null) return { value: null, gaps };
  const language = languageOf(path);
  if (!language) return { value: null, gaps: [path + ": unsupported language"] };
  if (language !== "typescript" && text.length > 2 ** 21) {
    return {
      value: null,
      gaps: [path + ": structural extraction limit exceeded (2,097,152 code units)"],
    };
  }
  const source = new Source(path, text);
  let program: Program | undefined;
  if (language === "typescript") program = yield* parseTypescript(view, read, source);
  else if (language === "python") python(source);
  else rust(source);
  const { symbols, imports, effects, starts } = source;
  const lines = Math.max(1, starts.length - Number(starts.at(-1) === text.length));
  return {
    source,
    program,
    value: { path, language, lines, symbols, imports, effects: [...effects].sort() },
    gaps: source.gaps,
  };
});
