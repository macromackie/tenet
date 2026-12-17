import { Effect } from "effect";
import { Visitor } from "oxc-parser";
import { Schema } from "effect";
import { lookup, memo } from "./cache.ts";
import * as D from "./decode.ts";
import type { Snapshot } from "../snapshot/index.ts";
import type { ParseFile } from "./parse.ts";
import { lexicalScopes } from "./scopes.ts";
import { typescriptMatches, publicNames, reexports, type Unit, type Names } from "./bindings.ts";
import type { Graph, Span, SymbolRef } from "./model.ts";
import { contents } from "./inputs.ts";
import { Source, sources } from "./source.ts";
import { pythonCode } from "./python.ts";
import { rustCode } from "./rust.ts";

const searchText = Effect.fnUntraced(function* (view: Snapshot, term: string) {
  const gaps: string[] = [];
  const value: Span[] = [];
  for (const path of view.projectedGlob("**/*")) {
    const text = yield* contents(view, path, gaps);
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

export type Result = { refs: Span[]; matches: SymbolRef[]; gaps: string[] };
function structuralMatches(unit: Unit, symbol: SymbolRef, result: Result) {
  const { source, file } = unit;
  const python = file.language === "python";
  const code = python ? pythonCode(source.text) : rustCode(source.text);
  const names = new Set([symbol.name]);
  for (const match of code.matchAll(/\b(\w+)\s+as\s+(\w+)/gu)) {
    if (match[1] === symbol.name && match[2]) names.add(match[2]);
  }
  if (file.path !== symbol.path) {
    for (const match of code.matchAll(/\b\w+\b/gu)) {
      if (names.has(match[0])) result.refs.push(source.at(match.index));
    }
  }
  structuralImplementations(unit, code, python, names, result);
}

function structuralImplementations(
  unit: Unit,
  code: string,
  python: boolean,
  names: Set<string>,
  result: Result,
) {
  const { source, file } = unit;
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

function privateReferences(unit: Unit, symbol: SymbolRef, result: Result) {
  const { visitor, scope } = lexicalScopes();
  const { source, program } = unit;
  if (!program || !symbol.name.startsWith("#")) return false;
  let declared = false;
  new Visitor({
    ...visitor,
    PrivateIdentifier(node) {
      if ("#" + node.name !== symbol.name) return;
      const entry = scope().privateMember(symbol.name);
      if (!entry) return;
      const matches = entry.starts.some((start) => {
        const at = source.at(start);
        return at.line === symbol.line && at.column === symbol.column;
      });
      if (!matches) return;
      declared = true;
      if (!entry.keys.includes(node.start)) result.refs.push(source.at(node.start));
    },
  }).visit(program);
  return declared;
}

function collectMatches(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  if (unit.program) typescriptMatches(unit, names, symbol, result);
  else structuralMatches(unit, symbol, result);
}

const index = Effect.fnUntraced(function* (
  view: Snapshot,
  parse: ParseFile,
  facts: Graph["linked"],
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
    const unit = { file, source: parsed.source, program: parsed.program ?? null };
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
  const names: Names = new Map([[symbol.path, publicNames(unit, symbol.name)]]);
  const consumers = new Set<Unit>([unit]);
  const queue = [symbol.path];
  for (const path of queue) {
    for (const caller of inventory.incoming.get(path) ?? []) {
      consumers.add(caller);
      const exported = names.getOrInsertComputed(caller.file.path, () => new Set());
      const count = exported.size;
      for (const name of reexports(caller, names, result.gaps)) exported.add(name);
      if (exported.size !== count) queue.push(caller.file.path);
    }
  }
  for (const file of consumers) {
    result.gaps.push(...(inventory.gaps.get(file.file.path) ?? []));
    collectMatches(file, names, symbol, result);
  }
}

export function symbolQueries(view: Snapshot, parse: ParseFile, linked: Graph["linked"]) {
  const inventory = memo(() => index(view, parse, linked));
  const compute = Effect.fnUntraced(function* (id: string) {
    const data = yield* inventory(".");
    const symbol = data.definitions.get(id);
    const unit = symbol && data.units.get(symbol.path);
    const result: Result = { matches: [], refs: [], gaps: [] };
    if (!unit || !symbol) {
      result.gaps.push("unknown symbol " + id);
      return result;
    }
    if (privateReferences(unit, symbol, result)) return result;
    if (symbol.shape === "method")
      result.gaps.push(id + ": method receivers require type information");
    related(unit, symbol, data, result);
    result.gaps = [...new Set(result.gaps)];
    return result;
  });
  const result = Schema.Struct({
    refs: Schema.Array(D.Span),
    matches: Schema.Array(D.SymbolRef),
    gaps: Schema.Array(Schema.String),
  });
  const resolve = memo((id) => {
    const query = compute(id);
    return parse.linked?.("symbolMatches", id, result, query) ?? query;
  });
  const references = lookup("references", Schema.Array(D.Span), function* (id) {
    const { refs, gaps } = yield* resolve(id);
    return { value: refs, gaps };
  });
  const implementations = lookup("implementations", Schema.Array(D.SymbolRef), function* (id) {
    const { matches, gaps } = yield* resolve(id);
    return { value: matches, gaps };
  });
  const search = lookup("search", Schema.Array(D.Span), function* (term) {
    return yield* searchText(view, term);
  });
  return { references, implementations, search };
}
