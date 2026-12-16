import type {
  Program,
  VisitorObject,
  MethodDefinition,
  TSMethodSignature,
  Class,
  Function as FunctionNode,
  CallExpression,
} from "oxc-parser";
import type { Source } from "./source.ts";
import { bindings, exportName } from "./patterns.ts";

export function visibility(program: Program) {
  const named = new Set<string>();
  const direct = new Set<number>();
  const top = new Set<number>();
  for (const node of program.body) {
    top.add(node.start);
    if (node.type === "ExportDefaultDeclaration") {
      direct.add(node.declaration.start);
      top.add(node.declaration.start);
      if (node.declaration.type === "Identifier") named.add(node.declaration.name);
    }
    if (node.type !== "ExportNamedDeclaration" || node.source) continue;
    if (node.declaration) {
      direct.add(node.declaration.start);
      top.add(node.declaration.start);
    }
    for (const spec of node.specifiers) named.add(exportName(spec.local));
  }
  return {
    top,
    exported: (start: number, name: string) =>
      direct.has(start) || (top.has(start) && named.has(name)),
  };
}

export function keyName(key: MethodDefinition["key"]) {
  if (key.type === "PrivateIdentifier") return "#" + key.name;
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal") return String(key.value);
  return null;
}

function context(s: Source, start: number, site: string) {
  const owner = s.enclosing(start);
  return owner === "<top>" ? site : owner + " → " + site;
}

function siteName(s: Source, callee: CallExpression["callee"]) {
  const expr = s.text.slice(callee.start, callee.end).replace(/\s+/gu, "");
  return /^[\w$.?]+$/u.test(expr) ? expr : (/\.([\w$]+)$/u.exec(expr)?.[1] ?? "call");
}

function callback(
  s: Source,
  node: CallExpression,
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

function properties(s: Source, covered: Set<number>, names: Map<number, string>): VisitorObject {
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

function expressions(s: Source, covered: Set<number>): VisitorObject {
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
): VisitorObject {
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
            exported: visible.exported(node.start, name),
            range: fn,
          });
          continue;
        }
        for (const name of bindings(item.id)) {
          const exported = visible.exported(node.start, name);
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

function implementations(program: Program) {
  const implemented = new Set<string>();
  for (const statement of program.body) {
    const decl = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (decl?.type === "FunctionDeclaration" && decl.id && decl.body) implemented.add(decl.id.name);
  }
  return implemented;
}

type Range = { start: number; end: number };
export function declarations(s: Source, program: Program): VisitorObject {
  const visible = visibility(program);
  const covered = new Set<number>();
  const publicMethods = new Set<number>();
  const implemented = implementations(program);
  function declare(node: Range, name: string, shape: string, erased = false) {
    const exported = visible.exported(node.start, name);
    return s.symbol({ name, shape, exported, range: node, erased });
  }
  function fn(node: FunctionNode) {
    const name = node.id?.name ?? "default";
    declare(node, name, "function", !node.body && !implemented.has(name));
  }
  function klass(node: Class) {
    const symbol = declare(node, node.id?.name ?? "default", "class", node.declare);
    if (symbol.exported) for (const member of node.body.body) publicMethods.add(member.start);
  }
  function method(node: MethodDefinition | TSMethodSignature) {
    if ("value" in node) covered.add(node.value.start);
    const name = keyName(node.key) || context(s, node.start, "computed member");
    if (node.computed) s.issue(node.start, "unsupported computed method");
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
    MethodDefinition: method,
    TSAbstractMethodDefinition: method,
    TSMethodSignature: method,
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
