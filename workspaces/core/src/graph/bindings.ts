import {
  type BindingPattern,
  type MemberExpression,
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
import type { FileFacts, SymbolRef } from "./index.ts";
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

function bindings(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  const { local, refs } = staticBindings(unit, names);
  if (unit.file.path === symbol.path) local.add(symbol.name);
  const { file, program } = unit;
  if (program)
    new Visitor({
      VariableDeclarator(node) {
        const specifier = request(node.init);
        if (!specifier) return;
        const remote = origin(file, specifier, names);
        if (remote && !bindPattern(node.id, remote, local, refs)) {
          result.gaps.push(file.path + ": unsupported import binding for " + specifier);
        }
      },
    }).visit(program);

  return { local, refs };
}

function matchesProperty(node: MemberExpression, symbol: SymbolRef, file: FileFacts, names: Names) {
  if (node.property.type !== "Identifier" || node.computed) return false;
  if (symbol.shape === "method" && node.property.name === symbol.name) return true;
  const specifier = request(node.object);
  if (!specifier) return false;
  return origin(file, specifier, names)?.has(node.property.name);
}

export function typescriptMatches(unit: Unit, names: Names, symbol: SymbolRef, result: Result) {
  const { source, program, file } = unit;
  if (!program) return;
  const { local, refs } = bindings(unit, names, symbol, result);
  const ignored = new Set<number>();
  const expression = (node: { start: number; end: number }) =>
    source.text.slice(node.start, node.end);
  new Visitor({
    ImportDeclaration(node) {
      for (const spec of node.specifiers) ignored.add(spec.local.start);
    },
    MemberExpression(node) {
      if (local.has(expression(node))) refs.add(node.property.start);
      if (matchesProperty(node, symbol, file, names)) refs.add(node.property.start);
      if (!node.computed) ignored.add(node.property.start);
    },
    Identifier(node) {
      if (local.has(node.name) && !ignored.has(node.start)) refs.add(node.start);
    },
    JSXIdentifier(node) {
      if (local.has(node.name)) refs.add(node.start);
    },
    ClassDeclaration(node) {
      const bases = (node.implements ?? []).map((item) => expression(item.expression));
      if (node.superClass) bases.push(expression(node.superClass));
      if (!bases.some((base) => local.has(base))) return;
      const at = source.at(node.start);
      const match = file.symbols.find(
        (s) => s.shape === "class" && s.line === at.line && s.column === at.column,
      );
      if (match) result.matches.push(match);
    },
  }).visit(program);
  if (file.path !== symbol.path) {
    for (const start of [...refs].sort((a, b) => a - b)) result.refs.push(source.at(start));
  }
}

export { Scope, lexicalScopes, type Binding } from "./scopes.ts";
