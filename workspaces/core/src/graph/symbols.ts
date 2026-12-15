import { Effect } from "effect";
import { parseSync, Visitor } from "oxc-parser";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { GraphParseError } from "./errors.ts";
import { lexicalScopes } from "./scopes.ts";
import { typescriptMatches, publicNames, reexports, type Unit, type Names } from "./bindings.ts";
import type { FileFacts, Graph, Span, SymbolRef } from "./index.ts";
import { contents } from "./inputs.ts";
import { Source, sources } from "./source.ts";
import { pythonCode } from "./python.ts";
import { rustCode } from "./rust.ts";

const searchLimit = 1000;

export const searchText = Effect.fnUntraced(function* (view: Snapshot, read: Reader, term: string) {
  const gaps: string[] = [];
  const value: Span[] = [];
  for (const path of yield* read.get(view.glob, "**/*")) {
    const text = yield* contents(view, read, path, gaps);
    if (text === null) continue;
    let index = text.indexOf(term);
    if (index === -1) continue;
    const source = new Source(path, text);
    while (index !== -1 && value.length < searchLimit) {
      value.push(source.at(index));
      index = text.indexOf(term, index + term.length);
    }
    if (index !== -1) gaps.push(path + ": search results truncated at " + searchLimit + " matches");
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

const loadUnit = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  file: FileFacts,
  gaps: string[],
) {
  const text = yield* contents(view, read, file.path, gaps);
  if (text === null) return null;
  const program =
    file.language === "typescript"
      ? yield* Effect.try({
          try: () => parseSync(file.path, text).program,
          catch: (cause) => new GraphParseError({ message: file.path, cause }),
        })
      : null;
  return { file, source: new Source(file.path, text), program };
});

const propagate = Effect.fnUntraced(function* (
  files: FileFacts[],
  names: Names,
  gaps: string[],
  load: (f: FileFacts) => ReturnType<typeof loadUnit>,
) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const file of files) {
      if (!file.imports.some((e) => e.to && names.has(e.to))) continue;
      const unit = yield* load(file);
      if (!unit) continue;
      const exported = names.get(file.path) ?? new Set<string>();
      const size = exported.size;
      for (const name of reexports(unit, names, gaps)) exported.add(name);
      if (size !== exported.size) {
        names.set(file.path, exported);
        changed = true;
      }
    }
  }
});

const inventory = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  facts: Graph["facts"],
  result: Result,
) {
  const files: FileFacts[] = [];
  for (const file of yield* sources(view, read)) {
    const { value, gaps } = yield* read.get(facts, file);
    if (value) files.push(value);
    result.gaps.push(...gaps);
  }
  return files;
});

function related(file: FileFacts, path: string, names: Names) {
  return file.path === path || file.imports.some((e) => e.to && names.has(e.to));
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

export const lookupSymbol = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  facts: Graph["facts"],
  id: string,
) {
  const path = id.slice(0, id.lastIndexOf("#"));
  const target = yield* read.get(facts, path);
  const symbol = target.value?.symbols.find((s) => s.id === id);
  const result: Result = { matches: [], refs: [], gaps: [...target.gaps] };
  if (!symbol || !target.value) {
    result.gaps.push("unknown symbol " + id);
    return result;
  }
  const units = new Map<string, Unit>();
  const load = Effect.fnUntraced(function* (file: FileFacts) {
    const unit = units.get(file.path) ?? (yield* loadUnit(view, read, file, result.gaps));
    if (unit) units.set(file.path, unit);
    return unit;
  });
  const definition = yield* load(target.value);
  if (!definition) return result;
  if (privateReferences(definition, symbol, result)) return result;
  if (symbol.shape === "method")
    result.gaps.push(id + ": method receivers require type information");
  const files = yield* inventory(view, read, facts, result);
  const names: Names = new Map([[path, publicNames(definition, symbol.name)]]);
  yield* propagate(files, names, result.gaps, load);
  for (const file of files) {
    if (!related(file, path, names)) continue;
    const unit = yield* load(file);
    if (!unit) continue;
    collectMatches(unit, names, symbol, result);
  }
  result.gaps = [...new Set(result.gaps)];
  return result;
});

function collectMatches(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  if (unit.program) typescriptMatches(unit, names, symbol, result);
  else structuralMatches(unit, symbol, result);
}
