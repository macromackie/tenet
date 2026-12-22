import { fingerprint, type Snapshot, type Entry } from "../../snapshot/index.ts";
import { issue, GraphDecodeError } from "./errors.ts";
import type { GraphIssue, ImportEdge, Span, SymbolRef } from "./file-schema.ts";
import { Effect } from "effect";

export function sources(view: Snapshot, root = ".") {
  const files = view.projectedGlob("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,py,rs}");
  return files.filter((file) => within({ root, file }));
}

type SymbolInput = Omit<SymbolRef, keyof Span | "id" | "lines" | "semanticKey"> & {
  range: { start: number; end: number };
  binding?: string;
};

export class Source {
  readonly starts = [0];
  readonly symbols: SymbolRef[] = [];
  readonly imports: ImportEdge[] = [];
  readonly effects = new Set<string>();
  readonly gaps: string[] = [];
  readonly linkedIssues: GraphIssue[] = [];
  private readonly ranges: {
    start: number;
    end: number;
    name: string;
    shape: string;
    binding: string;
  }[] = [];
  private readonly counts = new Map<string, number>();

  constructor(
    readonly path: string,
    readonly text: string,
  ) {
    for (const match of text.matchAll(/\r\n?|\n/gu))
      this.starts.push(match.index + match[0].length);
  }

  forOperations() {
    const copy = new Source(this.path, this.text);
    for (const range of this.ranges) copy.ranges.push(range);
    return copy;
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

  ownerKey(offset: number) {
    return fingerprint([
      this.path,
      this.ranges
        .filter((r) => r.start <= offset && offset < r.end)
        .map((r) => [r.shape, r.binding]),
    ]);
  }

  occurrence(node: { start: number }) {
    const syntax = JSON.stringify(node, (key, value: unknown) => {
      if (["start", "end", "loc", "raw", "range"].includes(key)) return;
      return typeof value === "bigint" ? String(value) : value;
    });
    return fingerprint([this.ownerKey(node.start), syntax]);
  }

  enclosing(offset: number) {
    const range = this.ranges.findLast((r) => r.start <= offset && offset < r.end);
    return range?.name ?? "<top>";
  }

  symbol({
    name,
    shape,
    exported,
    range: { start, end },
    erased = false,
    binding = name,
    ...fields
  }: SymbolInput) {
    const at = this.at(start);
    const count = (this.counts.get(name) ?? 0) + 1;
    this.counts.set(name, count);
    const base =
      this.path + "#" + name.replaceAll("%", "%25").replaceAll("#", "%23").replaceAll(":", "%3A");
    const id = count === 1 ? base : base + ":" + count;
    const lines = this.at(Math.max(start, end - 1)).line - at.line + 1;
    const owners = this.ranges
      .filter((r) => r.start <= start && end <= r.end)
      .map((r) => [r.shape, r.binding]);
    const semanticKey = JSON.stringify([this.path, owners, shape, binding]);
    if (/^(?:function|method|fn|class|def|impl|mod)$/u.test(shape))
      this.ranges.push({ start, end, name, shape, binding });
    const symbol = {
      ...at,
      semanticKey,
      ...fields,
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
    context: Pick<
      ImportEdge,
      "alias" | "declaration" | "module" | "sideEffectOnly" | "reference" | "wildcards"
    > & {
      usage?: ImportEdge["usage"];
    } = {},
  ) {
    if (!specifier || !specifier.isWellFormed())
      return void this.issue(start, "invalid import specifier");
    const at = this.at(start);
    const id = this.path + "@" + at.line + ":" + at.column + ":" + this.imports.length;
    this.imports.push({
      ...at,
      id,
      specifier,
      kind,
      typeOnly,
      erased,
      to: null,
      external: false,
      usage: erased ? "type" : "runtime",
      ...context,
    });
    if (!erased && context.usage !== "structural") this.effect(specifier);
  }

  effect(name: string) {
    const module = name.replace(/^(?:node:|bun:)/u, "").split(/[./:]/u)[0];
    if (!module) return;
    for (const [effect, names] of Object.entries(indicators)) {
      if (names.includes(module)) this.effects.add(effect);
    }
  }

  issue(
    start: number,
    detail: string,
    kind: GraphIssue["kind"] = "resolution",
    origin?: GraphIssue["origin"],
    macro?: GraphIssue["macro"],
  ) {
    const cause = issue({
      at: this.at(start),
      kind,
      detail,
      provenance: {
        ...(origin && { origin }),
        ...(macro && { macro }),
      },
    });
    this.linkedIssues.push(cause);
    return cause;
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

export function within({ root, file }: { root: string; file: string }) {
  return root === "." || file === root || file.startsWith(root + "/");
}

type Read = { view: Snapshot; path: string; gaps: string[]; entry?: Entry | null };
export const contents = Effect.fnUntraced(function* ({
  view,
  path,
  gaps,
  entry = view.projectedFile(path),
}: Read) {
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
