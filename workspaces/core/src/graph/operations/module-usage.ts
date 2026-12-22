import { ignoreSyntaxNames } from "../syntax/ast-scan.ts";
import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import type { TypeScriptFacts } from "../syntax/typescript-schema.ts";
import { directNames, exportName } from "../syntax/ts-declarations.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";
import { objectKey, propertyName } from "../syntax/expression-references.ts";
import type { Source } from "../syntax/source.ts";

type Usage = TypeScriptFacts["moduleUsage"];
type Forward = Usage["exports"][number];
type Imported = Omit<Usage["imports"][number], "names">;
type Module = {
  path: string;
  imports: Map<string, Imported>;
  exports: Forward[];
  values: Map<string, Oxc.Expression>;
};

function imported(program: Oxc.Program, source: Source) {
  const imports = new Map<string, Imported>();
  for (const node of program.body) {
    if (node.type !== "ImportDeclaration") continue;
    for (const spec of node.specifiers) {
      const local = spec.local.name;
      let name = spec.type === "ImportNamespaceSpecifier" ? "*" : "default";
      if (spec.type === "ImportSpecifier") name = exportName(spec.imported);
      const typeOnly =
        node.importKind === "type" ||
        (spec.type === "ImportSpecifier" && spec.importKind === "type");
      imports.set(local, {
        ...source.at(spec.start),
        specifier: node.source.value,
        imported: name,
        local,
        typeOnly,
      });
    }
  }
  return imports;
}

function forward(module: Module, source: Source, node: Oxc.ExportNamedDeclaration) {
  const type = node.exportKind === "type";
  if (node.declaration) {
    const declaration = node.declaration;
    const typeOnly =
      type ||
      declaration.type === "TSTypeAliasDeclaration" ||
      declaration.type === "TSInterfaceDeclaration";
    for (const { name, start } of directNames(declaration)) {
      module.exports.push({
        ...source.at(start),
        name,
        local: name,
        specifier: null,
        imported: null,
        typeOnly,
      });
    }
  }
  for (const spec of node.specifiers) {
    const local = exportName(spec.local);
    const binding = node.source
      ? { specifier: node.source.value, imported: local, typeOnly: false }
      : module.imports.get(local);
    const typeOnly = type || spec.exportKind === "type";
    module.exports.push({
      ...source.at(spec.start),
      name: exportName(spec.exported),
      local,
      ...origin(binding, typeOnly),
    });
  }
}

function origin(
  binding: Pick<Imported, "specifier" | "imported" | "typeOnly"> | undefined,
  typeOnly: boolean,
) {
  return {
    specifier: binding?.specifier ?? null,
    imported: binding?.imported ?? null,
    typeOnly: typeOnly || !!binding?.typeOnly,
  };
}

function defaultExport(module: Module, source: Source, node: Oxc.ExportDefaultDeclaration) {
  const value = node.declaration;
  const local = value.type === "Identifier" ? value.name : "default";
  const binding = module.imports.get(local);
  module.exports.push({
    ...source.at(node.start),
    name: "default",
    local,
    imported: binding?.imported ?? null,
    specifier: binding?.specifier ?? null,
    typeOnly: value.type === "TSInterfaceDeclaration",
  });
  if (
    value.type !== "FunctionDeclaration" &&
    value.type !== "ClassDeclaration" &&
    value.type !== "TSInterfaceDeclaration"
  )
    module.values.set("default", unwrap(value));
}
function constants(module: Module, node: Oxc.Program["body"][number]) {
  const decl = node.type === "ExportNamedDeclaration" ? node.declaration : node;
  if (decl?.type === "VariableDeclaration" && decl.kind === "const") {
    for (const item of decl.declarations) {
      if (item.id.type === "Identifier" && item.init)
        module.values.set(item.id.name, unwrap(item.init));
    }
  }
}

const modulesByProgram = new WeakMap<Oxc.Program, Map<string, Module>>();
export function declarations(program: Oxc.Program, source: Source) {
  const paths = modulesByProgram.getOrInsertComputed(program, () => new Map());
  return paths.getOrInsertComputed(source.path, () => collectDeclarations(program, source));
}

function collectDeclarations(program: Oxc.Program, source: Source) {
  const module: Module = {
    path: source.path,
    imports: imported(program, source),
    exports: [],
    values: new Map(),
  };
  for (const node of program.body) {
    constants(module, node);
    if (node.type === "ExportNamedDeclaration") forward(module, source, node);
    if (node.type === "ExportAllDeclaration") {
      const name = node.exported ? exportName(node.exported) : "*";
      module.exports.push({
        ...source.at(node.start),
        name,
        local: "*",
        imported: "*",
        specifier: node.source.value,
        typeOnly: node.exportKind === "type",
      });
    }
    if (node.type === "ExportDefaultDeclaration") defaultExport(module, source, node);
  }
  return module;
}

export function ignoredNames(ignore: WeakSet<object>): Oxc.VisitorObject {
  return {
    ...ignoreSyntaxNames(ignore),
    ExportDefaultDeclaration(node) {
      if (node.declaration.type === "Identifier") ignore.add(node.declaration);
    },
    ExportAllDeclaration(node) {
      if (node.exported) ignore.add(node.exported);
    },
  };
}

function consumption({ scopes, program }: ScopedProgram, imports: Module["imports"]) {
  const ignore = new WeakSet<object>();
  const names = new Map<string, Set<string>>();
  const fields = new Map<string, Set<string>>();
  function use(node: { name: string }, name = "*") {
    if (ignore.has(node)) return;
    const entry = imports.get(node.name);
    if (!entry || scopes.at(node).declaringScope(node.name) !== scopes.root) return;
    if (entry.imported === "default" && entry.specifier.endsWith(".json"))
      fields.getOrInsertComputed(node.name, () => new Set()).add(name);
    names
      .getOrInsertComputed(node.name, () => new Set())
      .add(entry.imported === "*" ? name : entry.imported);
  }
  function member(node: { name: string }, name: string) {
    use(node, name);
    ignore.add(node);
  }
  new Visitor({
    ...ignoredNames(ignore),
    MemberExpression(node) {
      const object = unwrap(node.object);
      if (object.type === "Identifier") member(object, propertyName(node) ?? "*");
      if (!node.computed) ignore.add(node.property);
    },
    TSQualifiedName(node) {
      if (node.left.type === "Identifier") member(node.left, node.right.name);
      ignore.add(node.right);
    },
    JSXMemberExpression(node) {
      if (node.object.type === "JSXIdentifier") member(node.object, node.property.name);
      ignore.add(node.property);
    },
    VariableDeclarator(node) {
      if (node.id.type !== "ObjectPattern" || node.init?.type !== "Identifier") return;
      for (const prop of node.id.properties)
        use(node.init, prop.type === "Property" ? (objectKey(prop) ?? "*") : "*");
      ignore.add(node.init);
    },
    Identifier: use,
    JSXIdentifier: use,
  }).visit(program);
  return [...imports.values()].map((entry) => ({
    ...entry,
    names: [...(names.get(entry.local) ?? [])].sort(),
    ...(fields.has(entry.local) && { jsonFields: [...(fields.get(entry.local) ?? [])].sort() }),
  }));
}

function typeImports({ source, program }: ScopedProgram) {
  const result: Usage["imports"][number][] = [];
  new Visitor({
    TSImportType(node) {
      let qualifier = node.qualifier;
      while (qualifier?.type === "TSQualifiedName") qualifier = qualifier.left;
      const imported = qualifier?.type === "Identifier" ? qualifier.name : "*";
      result.push({
        ...source.at(node.start),
        specifier: node.source.value,
        typeOnly: true,
        imported,
        local: "",
        names: [imported],
      });
    },
  }).visit(program);
  return result;
}

export type ModuleDeclarations = Module;
export function localUsage(syntax: ScopedProgram) {
  const module = declarations(syntax.program, syntax.source);
  return {
    imports: [...consumption(syntax, module.imports), ...typeImports(syntax)],
    exports: module.exports,
  };
}
