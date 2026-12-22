import type * as Oxc from "oxc-parser";
import { bindings, exportName } from "../syntax/ts-declarations.ts";
import {
  isGlobalScript,
  isPureExpr,
  scanProgram,
  stripSpans,
  type ScanTarget,
  type SpanSlot,
} from "../syntax/ast-scan.ts";

const DEFAULT_LOCAL = "\0default";

type ExportEntry = {
  readonly exported: string;
  readonly local: string | null;
  readonly specifier: string | null;
  readonly imported: string | null;
  readonly ast: string;
};

type ImportEntry = {
  readonly specifier: string;
  readonly imported: string;
  readonly local: string;
  readonly namespace: boolean;
};

type BindingInfo = {
  readonly asts: string[];
  readonly refs: Set<string>;
  readonly writes: Set<string>;
  readonly order: number;
  impureUnexported: boolean;
  sideEffectClass: boolean;
};

export type ModuleModel = {
  readonly bindings: Map<string, BindingInfo>;
  readonly exports: Map<string, ExportEntry[]>;
  readonly imports: ImportEntry[];
  readonly typeImports: { readonly specifier: string; readonly imported: string }[];
  readonly wildcardReexports: { readonly specifier: string; readonly ast: string }[];
  readonly statements: { readonly ast: string; readonly refs: Set<string> }[];
  readonly opaque: boolean;
};

type Builder = Omit<ModuleModel, "typeImports" | "opaque"> & {
  readonly syntax: typeof stripSpans;
  readonly slots: SpanSlot[];
  opaque: boolean;
  nextOrder: number;
};

function getBinding(builder: Builder, name: string) {
  const existing = builder.bindings.get(name);
  if (existing) return existing;
  const binding: BindingInfo = {
    asts: [],
    refs: new Set(),
    writes: new Set(),
    order: builder.nextOrder++,
    impureUnexported: false,
    sideEffectClass: false,
  };
  builder.bindings.set(name, binding);
  return binding;
}

function addExport(
  builder: Builder,
  exported: string,
  name: string,
  ast: string,
  specifier: string | null = null,
) {
  const entries = builder.exports.getOrInsertComputed(exported, () => []);
  const local = specifier ? null : name;
  const imported = specifier ? name : null;
  entries.push({ exported, local, specifier, imported, ast });
}

function hasSideEffectClass(decl: Oxc.Node) {
  return (
    decl.type === "ClassDeclaration" &&
    (decl.decorators.length > 0 || decl.body.body.some((m) => m.type === "StaticBlock"))
  );
}

function addVarDecl(builder: Builder, decl: Oxc.VariableDeclaration, exported: boolean) {
  for (const item of decl.declarations) {
    const ast = JSON.stringify([decl.kind, decl.declare, builder.syntax(item)]);
    const impure = !exported && !isPureExpr(item.init);
    const targets: ScanTarget[] = [];
    for (const name of bindings(item.id)) {
      const info = getBinding(builder, name);
      info.asts.push(ast);
      if (impure) info.impureUnexported = true;
      targets.push(info);
      if (exported) addExport(builder, name, name, JSON.stringify(["export-decl", "var", name]));
    }
    if (targets.length) builder.slots.push({ start: item.start, end: item.end, targets });
  }
}

function addDecl(builder: Builder, decl: Oxc.Declaration, exported: boolean) {
  if (decl.type === "VariableDeclaration") return addVarDecl(builder, decl, exported);
  if (!("id" in decl) || decl.id?.type !== "Identifier") {
    builder.opaque = true;
    return;
  }
  const info = getBinding(builder, decl.id.name);
  info.asts.push(builder.syntax(decl));
  builder.slots.push({ start: decl.start, end: decl.end, targets: [info] });
  if (hasSideEffectClass(decl)) info.sideEffectClass = true;
  if (exported)
    addExport(
      builder,
      decl.id.name,
      decl.id.name,
      JSON.stringify(["export-decl", decl.type, decl.id.name]),
    );
}

function importedName(specifier: Oxc.ImportDeclaration["specifiers"][number]) {
  if (specifier.type === "ImportNamespaceSpecifier") return "*";
  if (specifier.type === "ImportDefaultSpecifier") return "default";
  return exportName(specifier.imported);
}

function addImport(builder: Builder, node: Oxc.ImportDeclaration) {
  if (!node.specifiers.length) {
    builder.statements.push({ ast: builder.syntax(node), refs: new Set() });
    return;
  }
  for (const specifier of node.specifiers) {
    const namespace = specifier.type === "ImportNamespaceSpecifier";
    const imported = importedName(specifier);
    const local = specifier.local.name;
    builder.imports.push({ specifier: node.source.value, imported, local, namespace });
    const kind = specifier.type === "ImportSpecifier" ? specifier.importKind : null;
    getBinding(builder, local).asts.push(
      JSON.stringify(["import", node.importKind, node.source.value, imported, kind]),
    );
  }
}

function addNamedExport(builder: Builder, node: Oxc.ExportNamedDeclaration) {
  if (node.declaration) addDecl(builder, node.declaration, true);
  const kind = node.exportKind;
  for (const specifier of node.specifiers) {
    const local = exportName(specifier.local);
    const exported = exportName(specifier.exported);
    const source = node.source?.value ?? null;
    const itemKind = specifier.exportKind;
    const ast = JSON.stringify(["export-spec", kind, source, local, exported, itemKind]);
    addExport(builder, exported, local, ast, source);
  }
}

function addDefaultExport(builder: Builder, node: Oxc.ExportDefaultDeclaration) {
  const decl = node.declaration;
  if (decl.type === "Identifier")
    return addExport(
      builder,
      "default",
      decl.name,
      JSON.stringify(["export-default-id", decl.name]),
    );
  if (
    (decl.type === "FunctionDeclaration" ||
      decl.type === "ClassDeclaration" ||
      decl.type === "TSInterfaceDeclaration") &&
    decl.id
  ) {
    addDecl(builder, decl, false);
    return addExport(
      builder,
      "default",
      decl.id.name,
      JSON.stringify(["export-default-decl", decl.id.name]),
    );
  }
  const info = getBinding(builder, DEFAULT_LOCAL);
  info.asts.push(builder.syntax(decl));
  builder.slots.push({ start: decl.start, end: decl.end, targets: [info] });
  if (hasSideEffectClass(decl)) info.sideEffectClass = true;
  addExport(builder, "default", DEFAULT_LOCAL, '["export-default-expr"]');
}

const OPAQUE_TYPES = new Set([
  "TSImportEqualsDeclaration",
  "TSExportAssignment",
  "TSModuleDeclaration",
  "TSNamespaceExportDeclaration",
  "WithStatement",
]);

function isDeclaration(node: Oxc.Statement): node is Oxc.Declaration {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "TSDeclareFunction" ||
    node.type === "ClassDeclaration" ||
    node.type === "TSInterfaceDeclaration" ||
    node.type === "TSTypeAliasDeclaration" ||
    node.type === "TSEnumDeclaration" ||
    node.type === "VariableDeclaration"
  );
}

function addStatement(builder: Builder, node: Oxc.Statement) {
  if (node.type === "EmptyStatement") return;
  if (node.type === "ImportDeclaration") return addImport(builder, node);
  if (node.type === "ExportNamedDeclaration") return addNamedExport(builder, node);
  if (node.type === "ExportDefaultDeclaration") return addDefaultExport(builder, node);
  if (node.type === "ExportAllDeclaration")
    return void builder.wildcardReexports.push({
      specifier: node.source.value,
      ast: builder.syntax(node),
    });
  if (isDeclaration(node)) return addDecl(builder, node, false);
  if (OPAQUE_TYPES.has(node.type)) {
    builder.opaque = true;
    return;
  }
  const refs = new Set<string>();
  builder.statements.push({ ast: builder.syntax(node), refs });
  builder.slots.push({ start: node.start, end: node.end, targets: [{ refs }] });
}

export function analyzeModule(
  path: string,
  program: Oxc.Program,
  mode: "diff" | "caller",
): ModuleModel {
  const builder: Builder = {
    syntax: mode === "diff" ? stripSpans : () => "",
    bindings: new Map(),
    exports: new Map(),
    imports: [],
    wildcardReexports: [],
    statements: [],
    slots: [],
    opaque: isGlobalScript(path, program),
    nextOrder: 0,
  };
  for (const node of program.body) addStatement(builder, node);
  builder.slots.sort((x, y) => x.start - y.start);
  const { typeImports, hasEval } = scanProgram(program, builder.slots);
  return {
    bindings: builder.bindings,
    exports: builder.exports,
    imports: builder.imports,
    typeImports,
    wildcardReexports: builder.wildcardReexports,
    statements: builder.statements,
    opaque: builder.opaque || hasEval,
  };
}

export function localFlow(model: ModuleModel) {
  const dependents = new Map<string, string[]>();
  const effects = new Set<string>();
  for (const statement of model.statements) for (const ref of statement.refs) effects.add(ref);
  for (const [name, info] of model.bindings) {
    if (info.impureUnexported || info.sideEffectClass) effects.add(name);
    for (const ref of info.refs) {
      if (ref !== name) dependents.getOrInsertComputed(ref, () => []).push(name);
    }
    for (const target of info.writes) {
      if (model.bindings.has(target)) dependents.getOrInsertComputed(name, () => []).push(target);
    }
  }
  return { dependents, effects };
}

export function propagateLocals(
  flows: readonly {
    dependents: ReadonlyMap<string, readonly string[]>;
    effects: ReadonlySet<string>;
  }[],
  tainted: Set<string>,
) {
  // Set iteration visits newly added names once, including across the two revisions.
  for (const name of tainted) {
    for (const { dependents, effects } of flows) {
      if (effects.has(name)) return true;
      for (const next of dependents.get(name) ?? []) tainted.add(next);
    }
  }
  return false;
}
