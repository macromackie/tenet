import { Constructions } from "./data-construction.ts";
import type * as Oxc from "oxc-parser";
import type { ExportNamedDeclaration, ExportDefaultDeclaration, Program } from "oxc-parser";
import { valueBinding, reference } from "../syntax/expression-references.ts";
import type { Operations } from "./operation-log.ts";
import type { Binding, Scope } from "../syntax/scopes.ts";
import { directNames, exportName } from "../syntax/ts-declarations.ts";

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
  const proof = erased ? undefined : log.data.construct(localName, exportedName, start, binding);
  const summary = proof === "data" ? undefined : proof;
  log.expose(log.source.at(start), localName, exportedName, binding, erased, summary);
  if (erased || !binding) return;
  if (!proof) log.data.checkExport(start, exportedName, binding);
  exposeMembers(log, start, exportedName, binding, new Set(), !!proof);
}

function exposeMembers(
  log: Operations,
  start: number,
  prefix: string,
  binding: Binding,
  seen: Set<Binding>,
  summarized = false,
) {
  if (seen.has(binding)) return;
  if (!summarized && !seen.values().some((parent) => parent.open))
    log.data.exported(prefix, binding);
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
  log.data.constructions = new Constructions(program, scope, log.file);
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

function invalidExport(binding: Binding, log: Operations, name: string) {
  return binding.open || binding.dynamic || log.exports.some((e) => e.exportedName === name);
}
function exposeProperties(log: Operations, start: number, members: Map<string, Binding>) {
  for (const [name, child] of members) {
    if (invalidExport(child, log, name)) log.source.gap(start, "unsupported CommonJS export");
    else log.expose(log.source.at(start), child.name, name, child);
  }
}

export function commonJs(
  log: Operations,
  scope: Scope,
  node: Oxc.AssignmentExpression,
  path: string,
  direct: boolean,
) {
  const key = /^(?:module\.exports|exports)(?:\.(\w+))?$/u.exec(path);
  const binding = valueBinding(node.right, scope, "default");
  const name = key?.[1] ?? "default";
  if (!direct || !key || node.operator !== "=" || !binding || invalidExport(binding, log, name))
    return log.source.gap(node.start, "unsupported CommonJS export");
  const at = log.source.at(node.start);
  log.expose(at, binding.name, name, binding);
  if (name === "default" && binding.members) exposeProperties(log, node.start, binding.members);
  else log.data.checkExport(node.start, name, binding);
}
