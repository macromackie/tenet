import type {
  AssignmentExpression,
  Expression,
  VariableDeclarator,
  ArrayPattern,
} from "oxc-parser";
import { bindProperties, member, propertyName, valueBinding } from "./references.ts";
import { unwrap } from "./typescript.ts";
import type { Operations } from "./operations.ts";
import type { Binding, Scope } from "./scopes.ts";
import type { Local } from "./decode.ts";
import type { Source } from "./source.ts";

export type DataCheck = (typeof Local.Type)["dataChecks"][number] & { exported?: string };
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

  constructor(
    private readonly source: Source,
    private readonly paths: Map<string, string | null>,
  ) {}

  exported(name: string, binding: Binding) {
    const imports = new Set<Binding>();
    if (dependencies(binding, imports, new Set()) && !imports.size) this.dataExports.push(name);
  }

  checkExport(start: number, name: string, binding: Binding) {
    if (!binding.members && !binding.dynamic && !binding.open) return;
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
      if (value.index && (callback || (!value.index.projected && mayCarryOperation(value))))
        this.checkIndex(value, value.index.start);
      if (value.members) for (const child of value.members.values()) values.add(child);
    }
  }

  checkIndex(binding: Binding, start: number, callee?: number) {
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

function frozen(callee: Expression, scope: Scope) {
  return (
    callee.type === "Identifier" && callee.name === "Object" && scope.lookup("Object") === undefined
  );
}

function boundFunction(receiver: Expression, scope: Scope, name: string) {
  const fn = valueBinding(receiver, scope, name);
  if (fn?.specifier || fn?.callable) return fn;
  return null;
}
function initializer(value: Expression, scope: Scope, name: string) {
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

export function alias(log: Operations, node: VariableDeclarator, scope: Scope) {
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
  bindProperties(scope, node.id, binding, (start) =>
    log.source.gap(start, "unsupported import binding"),
  );
}

function bindElements(scope: Scope, pattern: ArrayPattern, binding: Binding) {
  for (const [i, element] of pattern.elements.entries()) {
    if (element?.type === "Identifier") scope.names.set(element.name, member(binding, String(i)));
  }
}

type Scopes = ReturnType<typeof import("./scopes.ts").syntaxScopes>;
type Resolver = (node: Expression) => Expression;
function namespace(binding: Binding) {
  return binding.name === "*" || binding.specifier === "effect";
}
export function importedCallable(
  expr: Expression,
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

export function schemaPredicate(expr: Expression, scopes: Scopes, resolve: Resolver) {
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
  node: AssignmentExpression,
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
