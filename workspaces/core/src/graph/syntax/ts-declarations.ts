import type * as Oxc from "oxc-parser";
import { issue } from "./errors.ts";
import type { GraphIssue } from "./file-schema.ts";
import type { Source } from "./source.ts";

const modules = new WeakMap<Oxc.Program, ReturnType<typeof scanModule>>();
export function visibility(program: Oxc.Program) {
  return modules.getOrInsertComputed(program, scanModule);
}
function implementation(node: Oxc.Statement) {
  const decl = node.type === "ExportNamedDeclaration" ? node.declaration : node;
  if (decl?.type === "FunctionDeclaration" && decl.body) return decl.id?.name;
  return;
}
function scanModule(program: Oxc.Program) {
  const implemented = new Set<string>();
  const named = new Set<string>();
  const direct = new Set<number>();
  const top = new Set<number>();
  for (const node of program.body) {
    const name = implementation(node);
    if (name !== undefined) implemented.add(name);
    top.add(node.start);
    if (node.type !== "ExportDefaultDeclaration" && node.type !== "ExportNamedDeclaration")
      continue;
    if (node.declaration) {
      direct.add(node.declaration.start);
      top.add(node.declaration.start);
    }
    if (node.type === "ExportDefaultDeclaration") {
      if (node.declaration.type === "Identifier") named.add(node.declaration.name);
      continue;
    }
    if (node.source) continue;
    for (const spec of node.specifiers) named.add(exportName(spec.local));
  }
  return {
    top,
    implemented,
    exported: ({ start, name }: { start: number; name: string }) =>
      direct.has(start) || (top.has(start) && named.has(name)),
  };
}

export function keyName(key: Oxc.MethodDefinition["key"]) {
  if (key.type === "PrivateIdentifier") return "#" + key.name;
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal") return String(key.value);
  return null;
}

function context(s: Source, start: number, site: string) {
  const owner = s.enclosing(start);
  return owner === "<top>" ? site : owner + " → " + site;
}

function siteName(s: Source, callee: Oxc.CallExpression["callee"]) {
  const expr = s.text.slice(callee.start, callee.end).replace(/\s+/gu, "");
  return /^[\w$.?]+$/u.test(expr) ? expr : (/\.([\w$]+)$/u.exec(expr)?.[1] ?? "call");
}

function callback(
  s: Source,
  node: Oxc.CallExpression,
  names: Map<number, string>,
  sites: Map<number, string>,
) {
  const label = siteName(s, node.callee);
  for (const [index, arg] of node.arguments.entries()) {
    if (arg.type !== "FunctionExpression" && arg.type !== "ArrowFunctionExpression") continue;
    const binding = names.get(node.start);
    const site = label + " callback" + (index ? " (argument " + (index + 1) + ")" : "");
    const name = binding && index === 0 ? binding : context(s, node.start, site);
    names.set(arg.start, arg.id?.name ?? name);
    sites.set(arg.start, JSON.stringify(["callback", binding, label, index, arg.id?.name]));
  }
}

function properties(
  s: Source,
  covered: Set<number>,
  names: Map<number, string>,
): Oxc.VisitorObject {
  return {
    Property(node) {
      const fn = node.value;
      if (fn.type !== "FunctionExpression" && fn.type !== "ArrowFunctionExpression") return;
      const name = keyName(node.key) || context(s, node.start, "computed member");
      if (node.method || node.kind !== "init") {
        covered.add(fn.start);
        s.symbol({ name, shape: "function", exported: false, range: node });
      } else names.set(fn.start, name);
    },
    PropertyDefinition(node) {
      if (node.key.type === "PrivateIdentifier") {
        const name = "#" + node.key.name;
        const value = node.value;
        const fn =
          value?.type === "ArrowFunctionExpression" || value?.type === "FunctionExpression";
        if (fn) covered.add(value.start);
        s.symbol({
          name,
          shape: fn ? "function" : "field",
          exported: false,
          range: node,
        });
      } else if (node.value)
        names.set(node.value.start, keyName(node.key) || context(s, node.start, "computed member"));
    },
  };
}

function expressions(s: Source, covered: Set<number>): Oxc.VisitorObject {
  const names = new Map<number, string>();
  const sites = new Map<number, string>();
  function collect(node: { start: number; end: number }, name?: string) {
    if (covered.has(node.start)) return;
    const label = names.get(node.start) ?? name ?? context(s, node.start, "inline function");
    const binding = sites.get(node.start) ?? names.get(node.start) ?? name ?? "inline";
    s.symbol({
      name: label,
      shape: "function",
      exported: false,
      range: node,
      binding,
    });
  }
  return {
    CallExpression(node) {
      callback(s, node, names, sites);
    },
    VariableDeclarator(node) {
      if (node.init && node.id.type === "Identifier") names.set(node.init.start, node.id.name);
    },
    ...properties(s, covered, names),
    ArrowFunctionExpression: (node) => collect(node),
    FunctionExpression: (node) => collect(node, node.id?.name),
    ExportDefaultDeclaration(node) {
      const fn = node.declaration;
      if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return;
      covered.add(fn.start);
      s.symbol({
        name: "default",
        shape: "function",
        exported: true,
        range: fn,
      });
    },
  };
}

function variables(
  s: Source,
  visible: ReturnType<typeof visibility>,
  covered: Set<number>,
): Oxc.VisitorObject {
  return {
    VariableDeclaration(node) {
      if (!visible.top.has(node.start)) return;
      for (const item of node.declarations) {
        const fn = item.init;
        if (
          item.id.type === "Identifier" &&
          (fn?.type === "ArrowFunctionExpression" || fn?.type === "FunctionExpression")
        ) {
          const name = item.id.name;
          covered.add(fn.start);
          s.symbol({
            name,
            shape: "function",
            exported: visible.exported({ start: node.start, name }),
            range: fn,
          });
          continue;
        }
        for (const name of bindings(item.id)) {
          const exported = visible.exported({ start: node.start, name });
          s.symbol({
            name,
            shape: node.kind,
            exported,
            range: item,
            erased: !!node.declare,
          });
        }
      }
    },
  };
}

type Method = Oxc.MethodDefinition | Oxc.TSMethodSignature;
export function methods(
  s: Source,
  issues: GraphIssue[],
  declare?: (node: Method) => void,
): Oxc.VisitorObject {
  function visit(node: Method) {
    if (node.computed)
      issues.push(
        issue({ at: s.at(node.start), kind: "resolution", detail: "unsupported computed method" }),
      );
    declare?.(node);
  }
  return {
    MethodDefinition: visit,
    TSAbstractMethodDefinition: visit,
    TSMethodSignature: visit,
  };
}

type Range = { start: number; end: number };
export function declarations(s: Source, program: Oxc.Program): Oxc.VisitorObject {
  const visible = visibility(program);
  const covered = new Set<number>();
  const publicMethods = new Set<number>();

  function declare(node: Range, name: string, shape: string, erased = false) {
    const exported = visible.exported({ start: node.start, name });
    return s.symbol({ name, shape, exported, range: node, erased });
  }
  function fn(node: Oxc.Function) {
    const name = node.id?.name ?? "default";
    declare(node, name, "function", !node.body && !visible.implemented.has(name));
  }
  function klass(node: Oxc.Class) {
    const symbol = declare(node, node.id?.name ?? "default", "class", node.declare);
    if (symbol.exported) for (const member of node.body.body) publicMethods.add(member.start);
  }
  function method(node: Method) {
    if ("value" in node) covered.add(node.value.start);
    const name = keyName(node.key) || context(s, node.start, "computed member");
    const visible =
      publicMethods.has(node.start) &&
      !("accessibility" in node && node.accessibility === "private") &&
      node.key.type !== "PrivateIdentifier";
    const erased = !("value" in node && node.value.body);
    s.symbol({ name, shape: "method", exported: visible, range: node, erased });
  }
  return {
    FunctionDeclaration: fn,
    TSDeclareFunction: fn,
    ClassDeclaration: klass,
    ...methods(s, s.linkedIssues, method),
    TSInterfaceDeclaration: (node) => {
      const symbol = declare(node, node.id.name, "interface");
      if (symbol.exported) for (const item of node.body.body) publicMethods.add(item.start);
    },
    TSTypeAliasDeclaration: (node) => {
      declare(node, node.id.name, "type");
    },
    TSEnumDeclaration: (node) => {
      declare(node, node.id.name, "enum");
    },
    ...variables(s, visible, covered),
    ...expressions(s, covered),
  };
}

export function exportName(node: Oxc.ModuleExportName) {
  return node.type === "Identifier" ? node.name : node.value;
}

export function bindings(pattern: Oxc.BindingPattern): string[] {
  if (pattern.type === "Identifier") return [pattern.name];
  if (pattern.type === "AssignmentPattern") return bindings(pattern.left);
  const items = pattern.type === "ArrayPattern" ? pattern.elements : pattern.properties;
  return items.flatMap((item) => {
    if (!item) return [];
    if (item.type === "RestElement") return bindings(item.argument);
    return bindings(item.type === "Property" ? item.value : item);
  });
}

export function directNames(node: Oxc.Declaration) {
  if (node.type === "VariableDeclaration") {
    return node.declarations.flatMap((item) =>
      bindings(item.id).map((name) => ({ name, start: item.id.start })),
    );
  }
  if ("id" in node && node.id?.type === "Identifier") return [node.id];
  return [];
}
