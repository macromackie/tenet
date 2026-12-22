import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";
import type { FileFacts, SymbolRef, Span } from "../syntax/file-schema.ts";
import type { Source } from "../syntax/source.ts";
import { staticBindings, staticIndex, type Names } from "./static-bindings.ts";
import { request } from "../syntax/dynamic-imports.ts";

export type Unit = {
  index: ReturnType<typeof staticIndex>;
  lexical: string;
  file: FileFacts;
  source: Source;
  occurrences: ReturnType<typeof occurrenceIndex> | null;
  privateRefs: Map<string, number[]>;
};

function bindPattern(
  pattern: Oxc.BindingPattern,
  remote: Set<string>,
  local: Set<string>,
  refs: Set<number>,
) {
  if (pattern.type === "Identifier") {
    for (const name of remote) local.add(pattern.name + "." + name);
    if (remote.has("default")) local.add(pattern.name);
    return true;
  }
  if (pattern.type !== "ObjectPattern") return false;
  return destructure(pattern, remote, local, refs);
}

function destructure(
  pattern: Oxc.ObjectPattern,
  remote: Set<string>,
  local: Set<string>,
  refs: Set<number>,
) {
  for (const prop of pattern.properties) {
    if (prop.type !== "Property" || prop.computed || prop.key.type !== "Identifier") return false;
    if (!remote.has(prop.key.name)) continue;
    if (prop.value.type !== "Identifier") return false;
    refs.add(prop.key.start);
    local.add(prop.value.name);
  }
  return true;
}

function occurrenceIndex(program: Oxc.Program, source: Source) {
  const identifiers = new Map<string, number[]>();
  const methods = new Map<string, number[]>();
  const imports: { id: Oxc.BindingPattern; specifier: string }[] = [];
  const bases = new Map<string, number[]>();
  const direct: { specifier: string; name: string; start: number }[] = [];
  const ignored = new Set<number>();
  const expression = (node: { start: number; end: number }) =>
    source.text.slice(node.start, node.end);
  new Visitor({
    ImportDeclaration(node) {
      for (const spec of node.specifiers) ignored.add(spec.local.start);
    },
    MemberExpression(node) {
      identifiers.getOrInsertComputed(expression(node), () => []).push(node.property.start);
      if (node.computed || node.property.type !== "Identifier") return;
      ignored.add(node.property.start);
      const { name, start } = node.property;
      methods.getOrInsertComputed(name, () => []).push(start);
      const specifier = request(node.object);
      if (specifier) direct.push({ specifier, name, start });
    },
    Identifier(node) {
      if (!ignored.has(node.start))
        identifiers.getOrInsertComputed(node.name, () => []).push(node.start);
    },
    JSXIdentifier(node) {
      identifiers.getOrInsertComputed(node.name, () => []).push(node.start);
    },
    VariableDeclarator(node) {
      const specifier = request(node.init);
      if (specifier) imports.push({ id: node.id, specifier });
    },
    ClassDeclaration(node) {
      const at = source.at(node.start);
      const match = source.symbols.findIndex(
        (s) => s.shape === "class" && s.line === at.line && s.column === at.column,
      );
      if (match === -1) return;
      const names = (node.implements ?? []).map((item) => expression(item.expression));
      if (node.superClass) names.push(expression(node.superClass));
      for (const name of names) bases.getOrInsertComputed(name, () => []).push(match);
    },
  }).visit(program);
  return { imports, identifiers, methods, bases, direct };
}

const occurrences = new WeakMap<Source, ReturnType<typeof occurrenceIndex>>();
type Parsed = { source: Source; lexical: string; program: Oxc.Program | undefined };
export function symbolUnit(
  file: FileFacts,
  { program, source, lexical }: Parsed,
  privateRefs: Map<string, number[]>,
): Unit {
  return {
    file,
    source,
    lexical,
    privateRefs,
    index: staticIndex(file, program ?? null),
    occurrences: program
      ? occurrences.getOrInsertComputed(source, () => occurrenceIndex(program, source))
      : null,
  };
}

function bindings(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  const { local, refs } = staticBindings(unit.index, names);
  const index = unit.occurrences;
  if (!index) return;
  if (unit.file.path === symbol.path) local.add(symbol.name);
  for (const node of index.imports) {
    const { specifier } = node;
    const remote = names.get(unit.index.targets.get(specifier) ?? "");
    if (remote && !bindPattern(node.id, remote, local, refs))
      result.gaps.push(unit.file.path + ": unsupported import binding for " + specifier);
  }
  return { index, local, refs };
}

export function typescriptMatches(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  const bound = bindings(unit, names, symbol, result);
  if (!bound) return;
  const { index, local, refs } = bound;
  const matches = new Set<SymbolRef>();
  for (const name of local) {
    for (const position of index.bases.get(name) ?? []) {
      const item = unit.file.symbols[position];
      if (item) matches.add(item);
    }
    for (const start of index.identifiers.get(name) ?? []) refs.add(start);
  }
  result.matches.push(...matches);
  if (unit.file.path === symbol.path) return;
  memberSites(unit, names, symbol, index, refs);
  for (const start of [...refs].sort((a, b) => a - b)) result.refs.push(unit.source.at(start));
}
function memberSites(
  unit: Unit,
  names: Names,
  symbol: SymbolRef,
  index: ReturnType<typeof occurrenceIndex>,
  refs: Set<number>,
) {
  if (symbol.shape === "method")
    for (const start of index.methods.get(symbol.name) ?? []) refs.add(start);
  for (const { specifier, name, start } of index.direct) {
    if (names.get(unit.index.targets.get(specifier) ?? "")?.has(name)) refs.add(start);
  }
}

export type Result = { refs: Span[]; matches: SymbolRef[]; gaps: string[] };
