import { Effect } from "effect";
import { GraphParseError } from "./errors.ts";
import {
  parseSync,
  Visitor,
  type Expression,
  type Program,
  type VisitorObject,
  type MethodDefinition,
  type TSMethodSignature,
  type Class,
  type Function as FunctionNode,
} from "oxc-parser";
import type { Source } from "./source.ts";

import { bindings, exportName } from "./patterns.ts";
export { bindings, exportName, directNames } from "./patterns.ts";

function visibility(program: Program) {
  const named = new Set<string>();
  const direct = new Set<number>();
  const top = new Set<number>();
  for (const node of program.body) {
    top.add(node.start);
    if (node.type === "ExportDefaultDeclaration") {
      direct.add(node.declaration.start);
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

function keyName(key: MethodDefinition["key"]) {
  if (key.type === "PrivateIdentifier") return "#" + key.name;
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal") return String(key.value);
  return null;
}

function expressions(s: Source, covered: Set<number>): VisitorObject {
  const names = new Map<number, string>();
  function collect(node: { start: number; end: number }, name?: string) {
    if (covered.has(node.start)) return;
    const label = names.get(node.start) ?? name ?? "anonymous";
    s.symbol(label, "function", false, node.start, node.end);
  }
  return {
    VariableDeclarator(node) {
      if (node.init && node.id.type === "Identifier") names.set(node.init.start, node.id.name);
    },
    Property(node) {
      const fn = node.value;
      if (fn.type !== "FunctionExpression" && fn.type !== "ArrowFunctionExpression") return;
      const name = keyName(node.key) || "anonymous";
      if (node.method || node.kind !== "init") {
        covered.add(fn.start);
        s.symbol(name, "function", false, node.start, node.end);
      } else names.set(fn.start, name);
    },
    PropertyDefinition(node) {
      if (node.key.type === "PrivateIdentifier") {
        const name = "#" + node.key.name;
        const value = node.value;
        const fn =
          value?.type === "ArrowFunctionExpression" || value?.type === "FunctionExpression";
        if (fn) covered.add(value.start);
        s.symbol(name, fn ? "function" : "field", false, node.start, node.end);
      } else if (node.value) names.set(node.value.start, keyName(node.key) || "anonymous");
    },
    ArrowFunctionExpression: (node) => collect(node),
    FunctionExpression: (node) => collect(node, node.id?.name),
    ExportDefaultDeclaration(node) {
      const fn = node.declaration;
      if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return;
      covered.add(fn.start);
      s.symbol("default", "function", true, fn.start, fn.end);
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
          s.symbol(name, "function", visible.exported(node.start, name), fn.start, fn.end);
          continue;
        }
        for (const name of bindings(item.id)) {
          const exported = visible.exported(node.start, name);
          s.symbol(name, node.kind, exported, item.start, item.end, node.declare);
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
function declarations(s: Source, program: Program): VisitorObject {
  const visible = visibility(program);
  const covered = new Set<number>();
  const publicMethods = new Set<number>();
  const implemented = implementations(program);
  function declare(node: Range, name: string, shape: string, erased = false) {
    return s.symbol(name, shape, visible.exported(node.start, name), node.start, node.end, erased);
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
    const name = keyName(node.key) || "anonymous";
    if (node.computed) s.gap(node.start, "unsupported computed method");
    const visible =
      publicMethods.has(node.start) &&
      !("accessibility" in node && node.accessibility === "private") &&
      node.key.type !== "PrivateIdentifier";
    s.symbol(name, "method", visible, node.start, node.end, !("value" in node && node.value.body));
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

function imports(s: Source): VisitorObject {
  return {
    ImportDeclaration(node) {
      const types = node.specifiers.every(
        (spec) => spec.type === "ImportSpecifier" && spec.importKind === "type",
      );
      s.edge(
        node.start,
        node.source.value,
        "static",
        node.importKind === "type" || (node.specifiers.length > 0 && types),
        node.importKind === "type",
      );
    },
    ExportNamedDeclaration(node) {
      if (!node.source) return;
      const types =
        node.specifiers.length > 0 && node.specifiers.every((spec) => spec.exportKind === "type");
      s.edge(
        node.start,
        node.source.value,
        "reexport",
        node.exportKind === "type" || types,
        node.exportKind === "type",
      );
    },
    ExportAllDeclaration(node) {
      const erased = node.exportKind === "type";
      s.edge(node.start, node.source.value, "reexport", erased, erased);
    },
    TSImportType(node) {
      s.edge(node.start, node.source.value, "static", true);
    },
    TSImportEqualsDeclaration(node) {
      if (node.moduleReference.type === "TSExternalModuleReference") {
        s.edge(
          node.start,
          node.moduleReference.expression.value,
          "require",
          node.importKind === "type",
          node.importKind === "type",
        );
      }
    },
  };
}

function calls(s: Source): VisitorObject {
  return {
    ImportExpression(node) {
      s.effects.add("dynamic-import");
      if (node.source.type === "Literal" && typeof node.source.value === "string") {
        s.edge(node.start, node.source.value, "dynamic");
      } else s.gap(node.start, "non-literal import()");
    },
    CallExpression(node) {
      if (node.callee.type !== "Identifier") return;
      const name = node.callee.name;
      if (name !== "require") return s.effect(name);
      const arg = node.arguments[0];
      if (arg?.type === "Literal" && typeof arg.value === "string")
        s.edge(node.start, arg.value, "require");
      else s.gap(node.start, "non-literal require()");
    },
    MemberExpression(node) {
      if (node.object.type === "Identifier") s.effect(node.object.name);
    },
    NewExpression(node) {
      if (node.callee.type === "Identifier") s.effect(node.callee.name);
    },
  };
}

function globalScript(path: string, program: Program) {
  if (/\.[cm][jt]s$/u.test(path)) return false;
  const external = program.body.some(
    (node) =>
      node.type === "ImportDeclaration" ||
      node.type === "TSImportEqualsDeclaration" ||
      node.type === "TSExportAssignment" ||
      node.type.startsWith("Export"),
  );
  if (external) return false;
  if (!path.endsWith(".d.ts")) return true;
  return program.body.some(
    (node) => node.type !== "TSModuleDeclaration" || node.id.type !== "Literal",
  );
}

export function typescript(s: Source) {
  return Effect.try({
    try: () => extract(s),
    catch: (cause) => new GraphParseError({ message: s.path, cause }),
  });
}

function extract(s: Source) {
  const { program, errors } = parseSync(s.path, s.text);
  for (const error of errors) s.gap(error.labels[0]?.start ?? 0, "Oxc: " + error.message);
  new Visitor({ ...declarations(s, program), ...imports(s), ...calls(s) }).visit(program);
  return { program, errors, globalScript: globalScript(s.path, program) };
}

export function unwrap(node: Expression): Expression {
  switch (node.type) {
    case "SequenceExpression": {
      const last = node.expressions.at(-1);
      return last ? unwrap(last) : node;
    }
    case "ChainExpression":
    case "ParenthesizedExpression":
    case "TSNonNullExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
      return unwrap(node.expression);
    default:
      return node;
  }
}
