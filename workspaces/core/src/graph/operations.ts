import {
  Visitor,
  type AssignmentExpression,
  type ArrayPattern,
  type MemberExpression,
  type Expression,
  type ParamPattern,
  type Program,
  type ClassBody,
  type CallExpression,
  type NewExpression,
  type TaggedTemplateExpression,
  type VariableDeclarator,
  type VisitorObject,
} from "oxc-parser";
import { lexicalScopes, type Binding, type Scope } from "./bindings.ts";
import { bindProperties, member, propertyName, reference, valueBinding } from "./references.ts";
import { invocation, passed, superclass, transaction } from "./invocations.ts";
import { classify } from "./primitives.ts";
import { exportsOf } from "./exports.ts";
import { DataBindings } from "./data.ts";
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
  readonly exports: ExportOrigin[] = [];
  private readonly paths = new Map<string, string | null>();
  readonly data: DataBindings;
  readonly callbacks = new WeakSet<ParamPattern>();

  constructor(
    readonly source: Source,
    readonly file: FileFacts,
  ) {
    for (const edge of file.imports) this.paths.set(edge.specifier, edge.to);
    this.data = new DataBindings(source, this.paths);
  }

  markWorkspaceImports(scope: Scope) {
    for (const binding of scope.names.values()) {
      if (binding && this.origin(binding)) binding.workspace = true;
    }
  }

  isImportedJson(binding?: Binding | null) {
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
    const callable = scope.usedBeforeBinding.get(node.id.name);
    if (callable !== undefined) log.data.passed(binding, callable);
    return;
  }
  if (node.id.type === "ArrayPattern") return bindElements(scope, node.id, binding);
  if (node.id.type !== "ObjectPattern")
    return log.source.gap(node.start, "unsupported import binding");
  bindProperties(scope, node.id, binding, (start) =>
    log.source.gap(start, "unsupported import binding"),
  );
}

function bindElements(scope: Scope, pattern: ArrayPattern, binding: Binding) {
  for (const [i, element] of pattern.elements.entries()) {
    if (element?.type === "Identifier") scope.names.set(element.name, member(binding, String(i)));
  }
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
  if (log.isImportedJson(object)) log.source.gap(left.start, "mutation of imported JSON");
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

function callSites(
  log: Operations,
  scopes: ReturnType<typeof lexicalScopes>,
  calls: (() => void)[],
): VisitorObject {
  function returned(expression: Expression) {
    const current = scopes.scope();
    calls.push(() => passed(log, current, expression));
  }
  function collect(node: CallExpression | NewExpression | TaggedTemplateExpression) {
    const current = scopes.scope();
    const target = node.type === "TaggedTemplateExpression" ? node.tag : node.callee;
    current.noteCallback(target, log.callbacks);
    calls.push(() => invocation(log, current, node));
    if (node.type === "CallExpression")
      calls.push(() => transaction(node, current, scopes.functions));
  }
  return {
    CallExpression: collect,
    NewExpression: collect,
    TaggedTemplateExpression: collect,
    ArrowFunctionExpression(node) {
      scopes.fn(node);
      if (node.body.type !== "BlockStatement") returned(node.body);
    },
    ReturnStatement(node) {
      if (node.argument) returned(node.argument);
    },
  };
}

export function typescriptOperations(log: Operations, program: Program) {
  const calls: (() => void)[] = [];
  const scopes = lexicalScopes((node, current) => {
    calls.push(() => superclass(log, current, node));
  });
  const { visitor, scope } = scopes;
  new Visitor({
    ...visitor,
    ...callSites(log, scopes, calls),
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
    AssignmentExpression(node) {
      const current = scope();
      current.markWritten(node.left);
      calls.push(() => assignment(log, current, node));
    },
    MemberExpression(node) {
      const key = node.property;
      if (key.type === "PrivateIdentifier" && !scope().privateMember("#" + key.name))
        log.source.gap(node.start, "undeclared private member #" + key.name);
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
