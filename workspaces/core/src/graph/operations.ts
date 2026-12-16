import {
  Visitor,
  type AssignmentExpression,
  type MemberExpression,
  type Expression,
  type Program,
  type ClassBody,
  type VariableDeclarator,
} from "oxc-parser";
import { lexicalScopes, type Binding, type Scope } from "./bindings.ts";
import {
  bindProperties,
  dynamicLookup,
  member,
  propertyName,
  reference,
  valueBinding,
} from "./references.ts";
import { invoke, superclass, transaction } from "./invocations.ts";
import { classify } from "./primitives.ts";
import { exportsOf } from "./exports.ts";
import type { ExportOrigin, FileFacts, OperationRef, Span } from "./model.ts";
import type { Site as SiteSchema } from "./decode.ts";
import type { Source } from "./source.ts";

export { member };

export function canonical(binding: Binding) {
  if (binding.specifier === null) return binding.name;
  const module = binding.specifier
    .replace(/^node:/u, "")
    .replaceAll("/", ".")
    .replaceAll("::", ".");
  if (binding.name === "*" || binding.name === "default") return module;
  if (binding.specifier.includes("::") || binding.specifier === "urllib.request") {
    const [first] = binding.name.split(".");
    if (first && module.endsWith("." + first)) return module + binding.name.slice(first.length);
  }
  return module + "." + binding.name.replace(/^default\./u, "");
}

export type Site = typeof SiteSchema.Type;

export function operation(site: Site, counts: Map<string, number>): OperationRef {
  const { path, line, column, owner, kind, target, callee } = site;
  const key = path + "@" + owner + ":" + kind + ":" + target;
  const count = counts.get(key) ?? 0;
  counts.set(key, count + 1);
  return { path, line, column, kind, target, callee, id: key + "#" + count };
}

function invocationOrigin(binding?: Binding | null) {
  if (binding === null || binding?.local) return "local";
  return binding?.specifier ? "import" : "global";
}

export class Operations {
  readonly sites: Site[] = [];
  readonly resolvedIndexes = new WeakSet<MemberExpression>();
  readonly exports: ExportOrigin[] = [];
  private readonly paths = new Map<string, string | null>();

  constructor(
    readonly source: Source,
    readonly file: FileFacts,
  ) {
    for (const edge of file.imports) this.paths.set(edge.specifier, edge.to);
  }

  markWorkspaceImports(scope: Scope) {
    for (const binding of scope.names.values()) {
      if (binding && this.origin(binding)) binding.workspace = true;
    }
  }

  isData(binding?: Binding | null) {
    return this.origin(binding)?.endsWith(".json") === true;
  }

  private origin(binding?: Binding | null) {
    return binding?.specifier ? (this.paths.get(binding.specifier) ?? null) : null;
  }

  record(
    start: number,
    kind: OperationRef["kind"],
    target: string,
    callee: string | null,
    binding?: Binding | null,
    factory = false,
  ) {
    const at = this.source.at(start);
    let owner = this.source.enclosing(start);
    if (this.file.language === "python") {
      const fn = this.file.symbols.findLast(
        (s) => s.shape === "def" && s.line <= at.line && at.line < s.line + s.lines,
      );
      owner = fn?.name ?? "<top>";
    }
    const targetPath = this.origin(binding);
    let symbol = null;
    if (binding?.specifier) symbol = binding.name === "*" ? "default" : binding.name;
    this.sites.push({ ...at, owner, kind, target, callee, targetPath, symbol, factory });
  }

  invoke(
    start: number,
    callee: string,
    binding?: Binding | null,
    forced?: OperationRef["kind"],
    factory = false,
  ) {
    const targetPath = this.origin(binding);
    let target = callee.replace(/^(?:globalThis|window|global)\./u, "");
    if (binding) {
      if (binding.typeOnly) return this.source.gap(start, "type-only invocation");
      const symbol = binding.name === "*" ? "default" : binding.name;
      target = targetPath ? targetPath + "#" + symbol : canonical(binding);
    }
    const origin = invocationOrigin(binding);
    const kind = targetPath ? "call" : classify({ target, origin, language: this.file.language });
    this.record(start, forced ?? kind, target, callee, binding, factory);
  }

  expose(
    at: Span,
    localName: string,
    exportedName: string,
    binding?: Binding | null,
    type = false,
  ) {
    const sourcePath = this.origin(binding);
    const specifier = binding?.specifier;
    const sourceName = specifier ? binding.name : null;
    const typeOnly = type || !!binding?.typeOnly;
    this.exports.push({
      path: at.path,
      line: at.line,
      column: at.column,
      ...(specifier && !sourcePath ? { sourceModule: specifier } : {}),
      ...(binding?.factory ? { factory: true } : {}),
      localName,
      exportedName,
      sourcePath,
      sourceName,
      wildcard: sourceName === "*",
      typeOnly,
    });
  }
}

function alias(log: Operations, node: VariableDeclarator, scope: Scope) {
  if (!node.init) return;
  const binding = valueBinding(
    node.init,
    scope,
    node.id.type === "Identifier" ? node.id.name : "<pattern>",
  );
  if (!binding) return;
  if (node.id.type === "Identifier") {
    scope.names.set(node.id.name, binding);
    return;
  }
  if (node.id.type === "ArrayPattern") {
    for (const [i, element] of node.id.elements.entries()) {
      if (element?.type === "Identifier") scope.names.set(element.name, member(binding, String(i)));
    }
    return;
  }
  if (node.id.type !== "ObjectPattern")
    return log.source.gap(node.start, "unsupported import binding");
  bindProperties(scope, node.id, binding, (start) =>
    log.source.gap(start, "unsupported import binding"),
  );
}

function assignment(log: Operations, scope: Scope, node: AssignmentExpression) {
  const left = node.left;
  if (left.type === "Identifier") {
    scope.assign(left.name, valueBinding(node.right, scope, left.name));
    return;
  }
  if (left.type !== "MemberExpression") return;
  updateMember(log, scope, left, node.right);
}

function updateMember(log: Operations, scope: Scope, left: MemberExpression, right: Expression) {
  const path = reference(left, scope)?.callee;
  if (/^(?:module\.exports|exports)(?:\.|$)/u.test(path ?? ""))
    log.source.gap(left.start, "unsupported CommonJS export");
  const object = reference(left.object, scope)?.binding;
  if (log.isData(object)) log.source.gap(left.start, "mutation of imported JSON");
  if (object) assignProperty(object, left, right, scope);
}

function assignProperty(object: Binding, left: MemberExpression, right: Expression, scope: Scope) {
  if (!object.members) return;
  const key = propertyName(left);
  const value = valueBinding(right, scope, key ?? "<computed>");
  if (key && value) object.members.set(key, value);
  else object.open = true;
}

function privateFields(body: ClassBody, scope: Scope) {
  for (const item of body.body) {
    if (item.type !== "PropertyDefinition" || item.key.type !== "PrivateIdentifier" || !item.value)
      continue;
    const name = "#" + item.key.name;
    const field = scope.privateMember(name);
    const binding = valueBinding(item.value, scope, name);
    if (field && binding) field.binding = binding;
  }
}

function inspectMember(log: Operations, current: Scope, node: MemberExpression) {
  const key = node.property;
  if (key.type === "PrivateIdentifier" && !current.privateMember("#" + key.name))
    return log.source.gap(node.start, "undeclared private member #" + key.name);
  if (propertyName(node) !== null || log.resolvedIndexes.has(node)) return;
  const receiver = reference(node.object, current);
  if (!log.isData(receiver?.binding) && dynamicLookup(node, receiver, current))
    log.source.gap(node.start, "dynamic member binding");
}

export function typescriptOperations(log: Operations, program: Program) {
  const calls: (() => void)[] = [];
  const { visitor, scope, functions } = lexicalScopes((node, current) => {
    calls.push(() => superclass(log, current, node));
  });
  function collect(node: { callee: Expression }) {
    const current = scope();
    calls.push(() => invoke(log, current, node.callee));
  }
  new Visitor({
    ...visitor,
    ClassBody(node) {
      visitor.ClassBody?.(node);
      const current = scope();
      calls.push(() => privateFields(node, current));
    },
    VariableDeclarator(node) {
      const current = scope();
      current.shadow(node.id);
      calls.push(() => alias(log, node, current));
    },
    CallExpression(node) {
      const current = scope();
      collect(node);
      calls.push(() => transaction(node, current, functions));
    },
    NewExpression: collect,
    TaggedTemplateExpression: (node) => collect({ callee: node.tag }),
    AssignmentExpression(node) {
      const current = scope();
      current.markWritten(node.left);
      calls.push(() => assignment(log, current, node));
    },
    MemberExpression(node) {
      if (node.property.type !== "PrivateIdentifier" && propertyName(node) !== null) return;
      const current = scope();
      calls.push(() => inspectMember(log, current, node));
    },
    ImportExpression(node) {
      calls.push(() => log.invoke(node.start, "import"));
    },
  }).visit(program);
  log.markWorkspaceImports(scope());
  // Declarations below a call can shadow an outer binding throughout the block.
  for (const call of calls) call();
  exportsOf(log, scope(), program);
}
