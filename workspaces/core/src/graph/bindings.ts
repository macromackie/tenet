import {
  type BindingPattern,
  type VariableDeclarator,
  type ObjectPattern,
  type Expression,
  type SpreadElement,
  Visitor,
  type Program,
  type ExportDefaultDeclaration,
  type ImportDeclaration,
  type ExportNamedDeclaration,
  type ExportAllDeclaration,
} from "oxc-parser";
import type { FileFacts, SymbolRef } from "./model.ts";
import type { Source } from "./source.ts";
import type { Result } from "./symbols.ts";
import { exportName } from "./typescript.ts";

export type Unit = { file: FileFacts; source: Source; program: Program | null };
export type Names = Map<string, Set<string>>;

function origin(file: FileFacts, specifier: string, names: Names) {
  const target = file.imports.find((edge) => edge.specifier === specifier)?.to;
  return target ? names.get(target) : undefined;
}

function staticBindings(unit: Unit, names: Names) {
  const local = new Set<string>();
  const refs = new Set<number>();
  for (const node of unit.program?.body ?? []) {
    if (node.type !== "ImportDeclaration" && node.type !== "ExportNamedDeclaration") continue;
    if (!node.source) continue;
    const remote = origin(unit.file, node.source.value, names);
    if (remote) bindImport(node, remote, local, refs);
  }
  return { local, refs };
}

export function reexports(unit: Unit, names: Names, gaps: string[]) {
  const exposed = new Set<string>();
  if (!unit.program) return exposed;
  const { local } = staticBindings(unit, names);
  function unsupported() {
    gaps.push(unit.file.path + ": unsupported namespace re-export");
  }
  function forward(remote: Set<string>, name: string, alias: string) {
    if (remote.has(name)) exposed.add(alias);
    else if ([...remote].some((key) => key.startsWith(name + "."))) unsupported();
  }
  function forwardNamed(node: ExportNamedDeclaration) {
    const remote = node.source ? origin(unit.file, node.source.value, names) : local;
    if (!remote) return;
    for (const spec of node.specifiers) {
      forward(remote, exportName(spec.local), exportName(spec.exported));
    }
  }
  function forwardAll(node: ExportAllDeclaration) {
    const remote = origin(unit.file, node.source.value, names);
    if (!remote) return;
    if (node.exported) return unsupported();
    for (const name of remote) if (name !== "default") exposed.add(name);
  }
  for (const node of unit.program.body) {
    if (node.type === "ExportDefaultDeclaration" && node.declaration.type === "Identifier") {
      forward(local, node.declaration.name, "default");
    }
    if (node.type === "ExportNamedDeclaration") forwardNamed(node);
    if (node.type === "ExportAllDeclaration") forwardAll(node);
  }
  return exposed;
}

function defaultName(node: ExportDefaultDeclaration) {
  const decl = node.declaration;
  if (decl.type === "Identifier") return decl.name;
  if ("id" in decl) return decl.id?.name;
  return undefined;
}

export function publicNames(unit: Unit, name: string) {
  const result = new Set([name]);
  for (const node of unit.program?.body ?? []) {
    if (node.type === "ExportDefaultDeclaration") {
      if (defaultName(node) === name) result.add("default");
    }
    if (node.type === "ExportNamedDeclaration" && !node.source) {
      for (const spec of node.specifiers) {
        if (exportName(spec.local) === name) result.add(exportName(spec.exported));
      }
    }
  }
  return result;
}

function bindImport(
  node: ImportDeclaration | ExportNamedDeclaration,
  remote: Set<string>,
  local: Set<string>,
  refs: Set<number>,
) {
  for (const spec of node.specifiers) {
    if (spec.type === "ImportNamespaceSpecifier") {
      for (const name of remote) local.add(spec.local.name + "." + name);
      continue;
    }
    if (spec.type === "ImportDefaultSpecifier") {
      if (remote.has("default")) {
        local.add(spec.local.name);
        refs.add(spec.local.start);
      }
      continue;
    }
    const imported = spec.type === "ImportSpecifier" ? spec.imported : spec.local;
    if (!remote.has(exportName(imported))) continue;
    refs.add(imported.start);
    if (spec.type === "ImportSpecifier") local.add(spec.local.name);
  }
}

export function request(node: Expression | null): string | null {
  if (!node) return null;
  if (node.type === "AwaitExpression") return request(node.argument);
  if (node.type === "ImportExpression") return literal(node.source);
  if (
    node.type !== "CallExpression" ||
    node.callee.type !== "Identifier" ||
    node.callee.name !== "require"
  )
    return null;
  return literal(node.arguments[0]);
}

function literal(arg: Expression | SpreadElement | undefined) {
  if (arg?.type === "Literal" && typeof arg.value === "string") return arg.value;
  return null;
}

function bindPattern(
  pattern: BindingPattern,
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
  pattern: ObjectPattern,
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

function occurrenceIndex(unit: Unit) {
  const identifiers = new Map<string, number[]>();
  const methods = new Map<string, number[]>();
  const imports: VariableDeclarator[] = [];
  const bases = new Map<string, SymbolRef[]>();
  const direct: { specifier: string; name: string; start: number }[] = [];
  const ignored = new Set<number>();
  const { source, program, file } = unit;
  const expression = (node: { start: number; end: number }) =>
    source.text.slice(node.start, node.end);
  if (program)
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
        if (request(node.init)) imports.push(node);
      },
      ClassDeclaration(node) {
        const at = source.at(node.start);
        const match = file.symbols.find(
          (s) => s.shape === "class" && s.line === at.line && s.column === at.column,
        );
        if (!match) return;
        const names = (node.implements ?? []).map((item) => expression(item.expression));
        if (node.superClass) names.push(expression(node.superClass));
        for (const name of names) bases.getOrInsertComputed(name, () => []).push(match);
      },
    }).visit(program);
  return { imports, identifiers, methods, bases, direct };
}

const occurrences = new WeakMap<Unit, ReturnType<typeof occurrenceIndex>>();
function bindings(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  const { local, refs } = staticBindings(unit, names);
  const index = occurrences.getOrInsertComputed(unit, occurrenceIndex);
  if (unit.file.path === symbol.path) local.add(symbol.name);
  for (const node of index.imports) {
    const specifier = request(node.init);
    if (!specifier) continue;
    const remote = origin(unit.file, specifier, names);
    if (remote && !bindPattern(node.id, remote, local, refs))
      result.gaps.push(unit.file.path + ": unsupported import binding for " + specifier);
  }
  return { index, local, refs };
}

export function typescriptMatches(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  const { index, local, refs } = bindings(unit, names, symbol, result);
  const matches = new Set<SymbolRef>();
  for (const name of local) {
    for (const item of index.bases.get(name) ?? []) matches.add(item);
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
    if (origin(unit.file, specifier, names)?.has(name)) refs.add(start);
  }
}

export { Scope, lexicalScopes, type Binding } from "./scopes.ts";
