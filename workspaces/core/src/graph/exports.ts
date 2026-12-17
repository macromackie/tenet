import type { ExportNamedDeclaration, ExportDefaultDeclaration, Program } from "oxc-parser";
import type { Operations } from "./operations.ts";
import type { Scope, Binding } from "./scopes.ts";
import { directNames, exportName } from "./ts-declarations.ts";
import { reference, valueBinding } from "./references.ts";

function expose(
  log: Operations,
  start: number,
  localName: string,
  exportedName: string,
  binding?: Binding | null,
  type = false,
) {
  const erased =
    type ||
    (!binding?.specifier &&
      log.file.symbols.some(
        (s) => s.exported && s.name === localName && s.shape !== "method" && s.erased,
      ));
  log.expose(log.source.at(start), localName, exportedName, binding, erased);
  if (erased || !binding) return;
  log.data.checkExport(start, exportedName, binding);
  exposeMembers(log, start, exportedName, binding, new Set());
}

function exposeMembers(
  log: Operations,
  start: number,
  prefix: string,
  binding: Binding,
  seen: Set<Binding>,
) {
  if (seen.has(binding)) return;
  if (!seen.values().some((parent) => parent.open)) log.data.exported(prefix, binding);
  if (!binding.members) return;
  seen.add(binding);
  for (const [key, child] of binding.members) {
    const name = prefix + "." + key;
    log.expose(log.source.at(start), key, name, child);
    exposeMembers(log, start, name, child, seen);
  }
  seen.delete(binding);
}

function namedExports(log: Operations, scope: Scope, node: ExportNamedDeclaration) {
  const type = node.exportKind === "type";
  if (node.declaration) {
    const decl = node.declaration;
    const erased =
      type ||
      decl.type === "TSDeclareFunction" ||
      decl.type === "TSInterfaceDeclaration" ||
      decl.type === "TSTypeAliasDeclaration";
    for (const { name, start } of directNames(decl))
      expose(log, start, name, name, scope.lookup(name), erased);
  }
  for (const spec of node.specifiers) {
    const name = exportName(spec.local);
    const origin = node.source ? { specifier: node.source.value, name } : scope.lookup(name);
    expose(
      log,
      spec.start,
      name,
      exportName(spec.exported),
      origin,
      type || spec.exportKind === "type",
    );
  }
}

export function exportsOf(log: Operations, scope: Scope, program: Program) {
  for (const node of program.body) {
    if (node.type === "ExportNamedDeclaration") namedExports(log, scope, node);
    if (node.type === "ExportAllDeclaration") {
      const alias = node.exported ? exportName(node.exported) : "*";
      log.expose(
        log.source.at(node.start),
        "*",
        alias,
        { specifier: node.source.value, name: "*" },
        node.exportKind === "type",
      );
    }
    if (node.type === "ExportDefaultDeclaration") defaultExport(log, scope, node);
    if (node.type === "TSExportAssignment")
      log.source.gap(node.start, "unsupported export assignment");
  }
}

function defaultExport(log: Operations, scope: Scope, node: ExportDefaultDeclaration) {
  const decl = node.declaration;
  if ("id" in decl) {
    const name = decl.id?.name ?? "default";
    expose(
      log,
      decl.start,
      name,
      "default",
      scope.lookup(name),
      decl.type === "TSInterfaceDeclaration",
    );
    return;
  }
  const ref = reference(decl, scope);
  if (!ref && decl.type === "MemberExpression")
    log.source.gap(decl.start, "dynamic default export");
  expose(
    log,
    decl.start,
    ref?.callee ?? "default",
    "default",
    valueBinding(decl, scope, "default"),
  );
}
