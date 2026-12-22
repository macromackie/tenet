import { Path, SymbolRef, Span, type FileFacts } from "../syntax/file-schema.ts";
import { Effect, Schema } from "effect";
import { Visitor, type Program } from "oxc-parser";
import { lookup, memo, type ParseCache } from "../resolution/parse-cache.ts";
import { type Snapshot, Digest, fingerprint } from "../../snapshot/index.ts";
import type { ParseFile } from "../resolution/parser.ts";
import { reexports, type Names } from "./static-bindings.ts";
import { lexicalScopes } from "../syntax/scope-visitor.ts";
import { symbolUnit, typescriptMatches, type Unit, type Result } from "./symbol-matches.ts";
import { graphError, type GraphError } from "../syntax/errors.ts";
import type { FileQueries } from "../resolution/file-queries.ts";
import { contents, Source, sources } from "../syntax/source.ts";

const searchText = Effect.fnUntraced(function* (view: Snapshot, term: string) {
  const gaps: string[] = [];
  const value: Span[] = [];
  for (const path of view.projectedGlob("**/*")) {
    const text = yield* contents({ view, path, gaps });
    if (text === null) continue;
    let index = text.indexOf(term);
    if (index === -1) continue;
    const source = new Source(path, text);
    while (index !== -1) {
      value.push(source.at(index));
      index = text.indexOf(term, index + term.length);
    }
  }
  return { value, gaps };
});

function structuralMatches(unit: Unit, symbol: SymbolRef, result: Result) {
  const { source, file, lexical: code } = unit;
  const names = new Set([symbol.name]);
  for (const match of code.matchAll(/\b(\w+)\s+as\s+(\w+)/gu)) {
    if (match[1] === symbol.name && match[2]) names.add(match[2]);
  }
  if (file.path !== symbol.path) {
    for (const match of code.matchAll(/\b\w+\b/gu)) {
      if (names.has(match[0])) result.refs.push(source.at(match.index));
    }
  }
  structuralImplementations({ unit, names, result });
}
type Implementations = { unit: Unit; names: Set<string>; result: Result };
function structuralImplementations({ unit, names, result }: Implementations) {
  const { source, file, lexical: code } = unit;
  const python = file.language === "python";
  const pattern = python
    ? /\bclass\s+\w+\s*\(([^)]*)\)/gu
    : /\bimpl(?:<[^>]+>)?\s+([^{}]+?)\s+for\b/gu;
  for (const match of code.matchAll(pattern)) {
    if (!match[1]?.split(/\W+/u).some((name) => names.has(name))) continue;
    const at = source.at(match.index);
    const impl = file.symbols.find(
      (item) => item.line === at.line && item.shape === (python ? "class" : "impl"),
    );
    if (impl) result.matches.push(impl);
  }
}

const privateSites = new WeakMap<Source, Map<string, number[]>>();
function privateReferences(source: Source, program: Program | undefined) {
  const refs = new Map<string, number[]>();
  if (!program || !source.symbols.some((s) => s.name.startsWith("#"))) return refs;
  const { visitor, scope } = lexicalScopes();
  new Visitor({
    ...visitor,
    PrivateIdentifier(node) {
      const name = "#" + node.name;
      const entry = scope().privateMember(name);
      if (!entry) return;
      for (const start of entry.starts) {
        const at = source.at(start);
        const key = JSON.stringify([name, at.line, at.column]);
        const sites = refs.getOrInsertComputed(key, () => []);
        if (!entry.keys.includes(node.start)) sites.push(node.start);
      }
    },
  }).visit(program);
  return refs;
}

function collectMatches(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  if (unit.occurrences) typescriptMatches(unit, names, symbol, result);
  else structuralMatches(unit, symbol, result);
}

const index = Effect.fnUntraced(function* (
  view: Snapshot,
  parse: ParseFile,
  facts: FileQueries["linked"],
) {
  const units = new Map<string, Unit>();
  const incoming = new Map<string, Set<Unit>>();
  const definitions = new Map<string, SymbolRef>();
  const gaps = new Map<string, readonly string[]>();
  for (const path of sources(view)) {
    const result = yield* facts(path);
    gaps.set(path, result.gaps);
    const file = result.value;
    if (!file) continue;
    const parsed = yield* parse(path);
    if (!parsed.value) continue;
    const privateRefs = privateSites.getOrInsertComputed(parsed.source, () =>
      privateReferences(parsed.source, parsed.program),
    );
    const unit = symbolUnit(file, parsed, privateRefs);
    units.set(path, unit);
    for (const symbol of file.symbols) definitions.set(symbol.id, symbol);
    for (const edge of file.imports) {
      if (edge.to) incoming.getOrInsertComputed(edge.to, () => new Set()).add(unit);
    }
  }
  return { units, incoming, definitions, gaps };
});

function related(
  unit: Unit,
  symbol: SymbolRef,
  inventory: Effect.Success<ReturnType<typeof index>>,
  result: Result,
) {
  const names: Names = new Map([
    [symbol.path, new Set([symbol.name, ...(unit.index.publicNames.get(symbol.name) ?? [])])],
  ]);
  const consumers = new Set<Unit>([unit]);
  const queue = [symbol.path];
  for (const path of queue) {
    for (const caller of inventory.incoming.get(path) ?? []) {
      consumers.add(caller);
      const exported = names.getOrInsertComputed(caller.file.path, () => new Set());
      if (!caller.index.forwarded) continue;
      const count = exported.size;
      for (const name of reexports(caller.index, names, caller.file.path, result.gaps))
        exported.add(name);
      if (exported.size !== count) queue.push(caller.file.path);
    }
  }
  for (const file of consumers) {
    result.gaps.push(...(inventory.gaps.get(file.file.path) ?? []));
    collectMatches(file, names, symbol, result);
  }
}

type Inventory = Effect.Success<ReturnType<typeof index>>;
function resolveSymbol(data: Inventory, id: string) {
  const symbol = data.definitions.get(id);
  const unit = symbol && data.units.get(symbol.path);
  const result: Result = { matches: [], refs: [], gaps: [] };
  if (!unit || !symbol) {
    result.gaps.push("unknown symbol " + id);
    return result;
  }
  if (symbol.name.startsWith("#")) {
    const sites = unit.privateRefs.get(JSON.stringify([symbol.name, symbol.line, symbol.column]));
    if (sites) return { ...result, refs: sites.map((start) => unit.source.at(start)) };
  }
  if (symbol.shape === "method")
    result.gaps.push(id + ": method receivers require type information");
  related(unit, symbol, data, result);
  result.gaps = [...new Set(result.gaps)];
  return result;
}

const Relations = Schema.Struct({
  callers: Schema.Array(Path),
  implementations: Schema.Array(Path),
  gaps: Schema.Array(Schema.String),
  digest: Digest,
});
type Summary = typeof Relations.Type;
const emptyRelations: Summary = {
  callers: [],
  implementations: [],
  gaps: [],
  digest: fingerprint(["symbolSets/2", []]),
};
type RelationsCache = Map<string, Effect.Effect<Summary | null, GraphError>>;
const snapshots = new WeakMap<ParseCache, RelationsCache>();

function aggregate(file: FileFacts, data: Inventory) {
  const callers = new Set<string>();
  const implementations = new Set<string>();
  const sets = [];
  const gaps = new Set<string>();
  for (const symbol of file.symbols) {
    // Methods use the enclosing type's file-level reverse closure.
    if (symbol.shape === "method") continue;
    const result = resolveSymbol(data, symbol.id);
    for (const ref of result.refs) if (ref.path !== file.path) callers.add(ref.path);
    for (const impl of result.matches) implementations.add(impl.path);
    for (const gap of result.gaps) gaps.add(gap);
    sets.push([symbol.id, result.refs, result.matches]);
  }
  return {
    callers: [...callers],
    implementations: [...implementations],
    gaps: [...gaps],
    digest: fingerprint(["symbolSets/2", sets]),
  };
}

type Context = {
  view: Snapshot;
  parse: ParseFile;
  cache: ParseCache;
  linked: FileQueries["linked"];
  facts: FileQueries["facts"];
};
export function symbolQueries({ view, parse, linked, cache, facts }: Context) {
  const inventory = memo(() => index(view, parse, linked));
  const compute = Effect.fnUntraced(function* (id: string) {
    return resolveSymbol(yield* inventory("."), id);
  });
  const batch = Effect.fnUntraced(function* (path: string) {
    const { value } = yield* facts(path);
    if (!value) return null;
    if (value.symbols.every((symbol) => symbol.shape === "method")) return emptyRelations;
    const query = inventory(".").pipe(
      Effect.map((data) => aggregate(value, data)),
      Effect.mapError(graphError),
    );
    return yield* parse.linked ? parse.linked("symbolRelations", path, Relations, query) : query;
  });
  const relations = memo(
    batch,
    snapshots.getOrInsertComputed(cache, () => new Map()),
    (path) => view.id + ":" + path,
  );
  const result = Schema.Struct({
    refs: Schema.Array(Span),
    matches: Schema.Array(SymbolRef),
    gaps: Schema.Array(Schema.String),
  });
  const resolve = memo((id) => {
    const query = compute(id);
    return parse.linked?.("symbolMatches", id, result, query) ?? query;
  });
  const references = lookup("references", Schema.Array(Span), function* (id) {
    const { refs, gaps } = yield* resolve(id);
    return { value: refs, gaps };
  });
  const implementations = lookup("implementations", Schema.Array(SymbolRef), function* (id) {
    const { matches, gaps } = yield* resolve(id);
    return { value: matches, gaps };
  });
  const search = lookup("search", Schema.Array(Span), function* (term) {
    return yield* searchText(view, term);
  });
  return { relations, references, implementations, search };
}
