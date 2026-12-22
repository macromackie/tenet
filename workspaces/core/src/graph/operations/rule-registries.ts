import { Effect } from "effect";
import type { Expression, ObjectExpression } from "oxc-parser";
import { unwrap } from "../syntax/typescript-syntax.ts";
import { objectKey, propertyName } from "../syntax/expression-references.ts";
import { type ModuleDeclarations as Module, declarations } from "./module-usage.ts";
import type { ReadError } from "../syntax/errors.ts";
import type { TypeScriptFacts } from "../syntax/typescript-schema.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import type { FileQueries } from "../resolution/file-queries.ts";
import type { ParseFile } from "../resolution/parser.ts";

type Load = (path: string, specifier: string) => Effect.Effect<Module | null, ReadError>;
type Value = { module: Module; expr: Expression };
type Resolved = Effect.Effect<Value | null, ReadError>;
type Registry = TypeScriptFacts["moduleUsage"]["registries"][number];

function field(object: ObjectExpression, key: string) {
  for (const item of object.properties.toReversed()) {
    if (item.type === "SpreadElement" || objectKey(item) === null) return null;
    if (objectKey(item) === key) return unwrap(item.value);
  }
  return undefined;
}

class Values {
  constructor(readonly load: Load) {}
  resolve(module: Module, expr: Expression, depth = 0): Resolved {
    if (depth >= 64) return Effect.succeed(null);
    const value = unwrap(expr);
    if (value.type === "Identifier") return this.local(module, value.name, depth + 1);
    if (value.type !== "MemberExpression") return Effect.succeed({ module, expr: value });
    const key = propertyName(value);
    if (!key) return Effect.succeed(null);
    const ns = value.object.type === "Identifier" ? module.imports.get(value.object.name) : null;
    if (ns?.imported === "*") return this.remote(module, ns.specifier, key, depth + 1);
    return Effect.flatMap(this.resolve(module, value.object, depth + 1), (owner) => {
      if (owner?.expr.type !== "ObjectExpression") return Effect.succeed(null);
      const child = field(owner.expr, key);
      return child ? this.resolve(owner.module, child, depth + 1) : Effect.succeed(null);
    });
  }
  local(module: Module, name: string, depth = 0): Resolved {
    const value = module.values.get(name);
    if (value) return this.resolve(module, value, depth);
    const binding = module.imports.get(name);
    if (!binding || binding.typeOnly) return Effect.succeed(null);
    return this.remote(module, binding.specifier, binding.imported, depth);
  }
  remote(module: Module, specifier: string, name: string, depth = 0): Resolved {
    if (depth >= 64) return Effect.succeed(null);
    return Effect.flatMap(this.load(module.path, specifier), (other) => {
      if (!other) return Effect.succeed(null);
      const entry = other.exports.find((e) => e.name === name && !e.typeOnly);
      if (entry?.specifier && entry.imported)
        return this.remote(other, entry.specifier, entry.imported, depth + 1);
      if (entry) return this.local(other, entry.local, depth + 1);
      const stars = other.exports.filter((e) => e.name === "*" && !e.typeOnly);
      const star = stars[0]?.specifier;
      if (stars.length === 1 && star && name !== "default")
        return this.remote(other, star, name, depth + 1);
      return Effect.succeed(null);
    });
  }
}

const ruleName = Effect.fnUntraced(function* (values: Values, module: Module, expr: Expression) {
  let item = yield* values.resolve(module, expr);
  if (item?.expr.type === "ObjectExpression") {
    const name = field(item.expr, "name") ?? field(item.expr, "id");
    if (!name) return null;
    item = yield* values.resolve(item.module, name);
  }
  if (item?.expr.type === "Literal" && typeof item.expr.value === "string") return item.expr.value;
  return null;
});

const rules = Effect.fnUntraced(function* (values: Values, value: Value) {
  const { module, expr } = value;
  if (expr.type !== "ArrayExpression") return null;
  const names: string[] = [];
  for (const item of expr.elements) {
    if (!item || item.type === "SpreadElement") return null;
    const name = yield* ruleName(values, module, item);
    if (!name) return null;
    names.push(name);
  }
  return names;
});

const inspect = Effect.fnUntraced(function* (
  values: Values,
  module: Module,
  entry: Module["exports"][number],
) {
  const named = [entry.name, entry.local, entry.imported].some(
    (name) => name !== null && /^(?:rules|.*registry|.*ruleset)$/iu.test(name),
  );
  const value = yield* exported(values, module, entry);
  return yield* inspectValue(values, value, named);
});

function exported(values: Values, module: Module, entry: Module["exports"][number]) {
  return entry.specifier && entry.imported
    ? values.remote(module, entry.specifier, entry.imported)
    : values.local(module, entry.local);
}
const inspectValue = Effect.fnUntraced(function* (
  values: Values,
  value: Value | null,
  named: boolean,
) {
  if (!value) return named ? null : undefined;
  if (value.expr.type === "ObjectExpression") {
    const fieldValue = field(value.expr, "rules");
    if (!fieldValue) return named ? null : undefined;
    const resolved = yield* values.resolve(value.module, fieldValue);
    return resolved ? yield* rules(values, resolved) : null;
  }
  if (named) return yield* rules(values, value);
  return;
});

const registries = Effect.fnUntraced(function* (module: Module, load: Load) {
  const result: Registry[] = [];
  const values = new Values(load);
  for (const entry of module.exports) {
    if (entry.typeOnly || entry.imported === "*") continue;
    const names = yield* inspect(values, module, entry);
    if (names === undefined) continue;
    const { path, line, column, name } = entry;
    result.push({ path, line, column, name, rules: names });
  }
  return result;
});

export const moduleRegistries = Effect.fnUntraced(function* (
  syntax: ScopedProgram,
  parse: ParseFile,
  imports: FileQueries["imports"],
) {
  const module = declarations(syntax.program, syntax.source);
  const modules = new Map([[module.path, module]]);
  const load = Effect.fnUntraced(function* (path: string, specifier: string) {
    const edge = (yield* imports(path)).value.find((e) => e.specifier === specifier);
    if (!edge?.to) return null;
    const known = modules.get(edge.to);
    if (known) return known;
    const parsed = yield* parse.moduleSyntax(edge.to);
    if (!parsed.value || parsed.gaps.length) return null;
    const remote = declarations(parsed.value.program, parsed.value.source);
    modules.set(edge.to, remote);
    return remote;
  });
  return yield* registries(module, load);
});
