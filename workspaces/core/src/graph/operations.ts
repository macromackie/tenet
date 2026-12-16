import {
  Visitor,
  type AssignmentExpression,
  type MemberExpression,
  type Expression,
  type ObjectPattern,
  type Program,
  type ClassBody,
  type VariableDeclarator,
} from "oxc-parser";
import { lexicalScopes, type Binding, type Scope } from "./bindings.ts";
import { dynamicLookup, member, propertyName, reference, valueBinding } from "./references.ts";
import { invoke, superclass } from "./invocations.ts";
import { exportsOf } from "./exports.ts";
import type { ExportOrigin, FileFacts, OperationRef, Span } from "./model.ts";
import type { Site as SiteSchema } from "./decode.ts";
import type { Source } from "./source.ts";

export { member };

const primitives: readonly [OperationRef["kind"], RegExp][] = [
  ["eval", /^(?:eval|Function|builtins\.(?:eval|exec))$/u],
  ["dynamic-import", /^(?:import|require|__import__|importlib\.import_module|import_module)$/u],
  [
    "child-process",
    /^(?:child_process\.(?:exec(?:File)?|spawn)(?:Sync)?|child_process\.fork|Bun\.spawn(?:Sync)?|bun\.spawn(?:Sync)?|subprocess\.(?:run|Popen|call|check_call|check_output|getoutput|getstatusoutput)|os\.(?:system|popen|spawn\w+)|(?:std\.)?(?:process\.)?Command\.new)$/u,
  ],
  [
    "fs-write",
    /^(?:(?:std\.)?fs\.(?:promises\.)?(?:write\w*|appendFile|truncate|unlink|rename|rm|rmdir|mkdir|copyFile|createWriteStream|remove_file|create_dir_all)(?:Sync)?|(?:Bun|Deno)\.write\w*|(?:std\.fs\.)?File\.create|(?:\w+\.)*write_(?:text|bytes))$/u,
  ],
  [
    "network",
    /^(?:fetch|WebSocket|EventSource|axios|(?:axios|https?|net|requests|httpx|socket|urllib\.request|reqwest|ureq|(?:std\.net\.)?TcpStream)\.(?:get|post|put|delete|request|connect|send|urlopen|createConnection|socket|patch|head|options))$/u,
  ],
];

export function classify(
  target: string,
  shadowed: boolean,
  language: FileFacts["language"],
): OperationRef["kind"] {
  if (/(?:^|\.)(?:\$?(?:query|execute)Raw(?:Unsafe)?|rawQuery|rawSql)$/u.test(target))
    return "raw-sql";
  if (shadowed) return "call";
  if (
    /(?:^|\.)(?:db|database|sql|(?:bun:)?sqlite|pg|mysql2?|postgres|better-sqlite3|conn|connection|cursor|client|pool|knex|tx)\.(?:executescript|executemany|execute|query|raw|exec)$/iu.test(
      target,
    )
  )
    return "raw-sql";
  if (target === "exec") return language === "python" ? "eval" : "raw-sql";
  return primitives.find(([, pattern]) => pattern.test(target))?.[0] ?? "call";
}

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
    const kind = targetPath
      ? "call"
      : classify(target, binding === null || !!binding?.local, this.file.language);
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
  bindProperties(log, node.id, scope, binding);
}

function bindProperties(log: Operations, pattern: ObjectPattern, scope: Scope, binding: Binding) {
  for (const prop of pattern.properties) {
    if (
      prop.type === "Property" &&
      !prop.computed &&
      prop.key.type === "Identifier" &&
      prop.value.type === "Identifier"
    )
      scope.names.set(prop.value.name, member(binding, prop.key.name));
    else log.source.gap(prop.start, "unsupported import binding");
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
  const { visitor, scope } = lexicalScopes((node, current) => {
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
    CallExpression: collect,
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
  // Declarations below a call can shadow an outer binding throughout the block.
  for (const call of calls) call();
  exportsOf(log, scope(), program);
}
