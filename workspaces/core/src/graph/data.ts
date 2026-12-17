import type * as Oxc from "oxc-parser";
import { objectKey, member, propertyName, valueBinding } from "./references.ts";
import { unwrap } from "./typescript.ts";
import type { Operations } from "./operations.ts";
import type { Binding, Scope } from "./scopes.ts";
import type { Local } from "./decode.ts";
import type { Source } from "./source.ts";

export type DataCheck = (typeof Local.Type)["dataChecks"][number];
type Gap = { start: number; message: string };

function mayCarryOperation(binding: Binding) {
  const values = new Set([binding]);
  for (const value of values) {
    if (!value.local || value.driver || value.callable || value.unknownCallable) return true;
    const receiver = value.index?.receiver;
    if (receiver) values.add(receiver);
    if (value.members) for (const child of value.members.values()) values.add(child);
  }
  return false;
}

function importedValue(binding: Binding) {
  return binding.specifier && binding.name !== "*" && !binding.typeOnly;
}

function dependencies(binding: Binding, imports: Set<Binding>, seen: Set<Binding>): boolean {
  if (binding.open || seen.has(binding)) return false;
  if (binding.scalar || binding.scalarElements) return true;
  if (importedValue(binding)) {
    imports.add(binding);
    return true;
  }
  seen.add(binding);
  const receiver = binding.index?.receiver;
  const safe = receiver
    ? dependencies(receiver, imports, seen)
    : binding.members?.values().every((child) => dependencies(child, imports, seen));
  seen.delete(binding);
  return safe === true;
}

export class DataBindings {
  readonly dataExports: string[] = [];
  readonly dataChecks: DataCheck[] = [];

  private readonly source: Source;
  private readonly paths: Map<string, string | null>;
  // This mode is available only after the frozen project proves that all
  // primitive uses are accounted for at their invocation sites.
  private readonly primitive: boolean;
  constructor({
    source,
    paths,
    primitive,
  }: {
    source: Source;
    paths: Map<string, string | null>;
    primitive: boolean;
  }) {
    this.source = source;
    this.paths = paths;
    this.primitive = primitive;
  }

  exported(name: string, binding: Binding) {
    const imports = new Set<Binding>();
    if (dependencies(binding, imports, new Set()) && !imports.size) this.dataExports.push(name);
  }

  checkExport(start: number, name: string, binding: Binding) {
    if (!binding.members && !binding.dynamic && !binding.open) return;
    if (this.primitive && binding.members && !binding.index) return;
    const message = "unresolved aggregate export " + name;
    if (binding.index && !binding.local) {
      const gap = {
        start: binding.index.start,
        message: "dynamic member binding (" + message + ")",
      };
      this.require(binding, [gap], name);
    } else this.require(binding, [{ start, message }], name);
  }

  passed(binding: Binding, callback: boolean) {
    if (!binding.index && !binding.members) return;
    const values = new Set([binding]);
    for (const value of values) {
      if (value.index && (callback || this.needsProof(value)))
        this.checkIndex(value, value.index.start);
      if (value.members) for (const child of value.members.values()) values.add(child);
    }
  }

  private needsProof(value: Binding) {
    return !this.primitive && !value.index?.projected && mayCarryOperation(value);
  }

  checkIndex(binding: Binding, start: number, callee?: number) {
    if (this.primitive && binding.index?.projected && !sensitive(binding.name)) return true;
    const gaps = [{ start, message: "dynamic member binding" }];
    if (callee !== undefined)
      gaps.push({ start: callee, message: "unsupported dynamic callee (dynamic member)" });
    return this.require(binding, gaps);
  }

  private require(binding: Binding, gaps: Gap[], exported?: string) {
    const imports = new Set<Binding>();
    if (dependencies(binding, imports, new Set()) && this.checkImports(imports, gaps, exported))
      return true;
    for (const gap of gaps) this.source.gap(gap.start, gap.message);
    return false;
  }

  private checkImports(imports: Set<Binding>, gaps: Gap[], exported?: string) {
    const checks: DataCheck[] = [];
    for (const { specifier, name } of imports) {
      const path = specifier && this.paths.get(specifier);
      if (!path) return false;
      if (path.endsWith(".json")) continue;
      for (const { start, message } of gaps) {
        const at = this.source.at(start);
        const gap = at.path + ":" + at.line + ":" + at.column + " " + message;
        checks.push(exported ? { path, name, gap, exported } : { path, name, gap });
      }
    }
    if (exported && !checks.length && imports.size) this.dataExports.push(exported);
    this.dataChecks.push(...checks);
    return true;
  }
}

export function sensitive(name: string) {
  return /(?:^|\.)(?:raw|exec(?:Sync)?|unsafe|eval|Function|spawn(?:Sync)?|execFile(?:Sync)?|fork|\$?(?:query|execute)Raw(?:Unsafe)?|rawQuery|rawSql)$/u.test(
    name,
  );
}

function frozen(callee: Oxc.Expression, scope: Scope) {
  return (
    callee.type === "Identifier" && callee.name === "Object" && scope.lookup("Object") === undefined
  );
}

function boundFunction(receiver: Oxc.Expression, scope: Scope, name: string) {
  const fn = valueBinding(receiver, scope, name);
  if (fn?.specifier || fn?.callable) return fn;
  return null;
}
function initializer(value: Oxc.Expression, scope: Scope, name: string) {
  const expr = unwrap(value);
  if (expr.type === "CallExpression") {
    const callee = unwrap(expr.callee);
    if (callee.type === "MemberExpression") {
      const key = propertyName(callee);
      const [arg] = expr.arguments;
      if (key === "freeze" && frozen(callee.object, scope) && arg && arg.type !== "SpreadElement")
        return valueBinding(arg, scope, name);
      if (key === "bind") return boundFunction(callee.object, scope, name);
    }
  }
  return valueBinding(expr, scope, name);
}

export function alias(log: Operations, node: Oxc.VariableDeclarator, scope: Scope) {
  if (!node.init) return;
  const binding = initializer(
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
  bindProperties({
    scope,
    pattern: node.id,
    binding,
    unsupported: (start) => log.source.gap(start, "unsupported import binding"),
  });
}

function bindElements(scope: Scope, pattern: Oxc.ArrayPattern, binding: Binding) {
  for (const [i, element] of pattern.elements.entries()) {
    if (element?.type === "Identifier") scope.names.set(element.name, member(binding, String(i)));
  }
}

type Scopes = ReturnType<typeof import("./scopes.ts").syntaxScopes>;
type Resolver = (node: Oxc.Expression) => Oxc.Expression;
function namespace(binding: Binding) {
  return binding.name === "*" || binding.specifier === "effect";
}
export function importedCallable(
  expr: Oxc.Expression,
  scopes: Scopes,
  resolve: Resolver,
): Binding | undefined {
  const callee = resolve(expr);
  if (callee.type === "Identifier") {
    const binding = scopes.at(callee).lookup(callee.name);
    if (binding?.specifier && !binding.typeOnly) return binding;
  } else if (callee.type === "MemberExpression") {
    const key = propertyName(callee);
    const root = resolve(callee.object);
    if (!key || root.type !== "Identifier") return;
    const binding = importedCallable(root, scopes, resolve);
    if (binding && namespace(binding)) return member(binding, key);
  }
  return;
}

export function schemaPredicate(expr: Oxc.Expression, scopes: Scopes, resolve: Resolver) {
  if (expr.type !== "CallExpression" || expr.arguments.length !== 1) return false;
  const ref = importedCallable(expr.callee, scopes, resolve);
  return (
    (ref?.specifier === "effect" && ref.name === "Schema.is") ||
    (ref?.specifier === "effect/Schema" && ref.name === "is")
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
function patternTarget(value: Oxc.BindingProperty["value"]) {
  if (
    value.type === "AssignmentPattern" &&
    value.right.type === "ArrayExpression" &&
    !value.right.elements.length
  )
    return value.left;
  return value;
}

type Pattern = {
  scope: Scope;
  pattern: Oxc.ObjectPattern;
  binding: Binding;
  unsupported?: (start: number) => void;
};
export function bindProperties({ scope, pattern, binding, unsupported }: Pattern) {
  for (const prop of pattern.properties) {
    if (prop.type === "RestElement" && prop.argument.type === "Identifier") {
      scope.names.set(prop.argument.name, binding);
      continue;
    }
    if (prop.type === "Property") {
      const target = patternTarget(prop.value);
      const key = objectKey(prop);
      if (key && target.type === "Identifier") {
        scope.names.set(target.name, member(binding, key));
        continue;
      }
    }
    unsupported?.(prop.start);
  }
}
