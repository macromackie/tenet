import type * as Oxc from "oxc-parser";
import { directConstants, scanProgram } from "../syntax/ast-scan.ts";
import { member, objectKey, propertyName, reference } from "../syntax/expression-references.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";
import type { Binding, Scope } from "../syntax/scopes.ts";
import type { FileFacts } from "../syntax/file-schema.ts";
import {
  component,
  returned,
  knownStoryCallback,
  knownFilter,
  aggregateArgument,
  mutatedBindings,
} from "./data-functions.ts";
import { closed } from "./primitive-flow.ts";

type Fn = NonNullable<Binding["callable"]>;
type Value = "data" | "schema" | "story";
export type Requirement = {
  binding: Binding;
  expects: "data" | "schema" | "wrapper" | "component";
};

function imported(binding?: Binding | null): binding is Binding {
  return !!binding?.workspace && !binding.typeOnly && !binding.dynamic && !binding.driver;
}

function effectName(binding?: Binding | null) {
  if (!binding?.specifier || binding.workspace || binding.typeOnly) return;
  if (binding.specifier === "effect") return binding.name;
  if (binding.specifier === "effect/Schema") return "Schema." + binding.name;
  return;
}

function schemaConstructor(name?: string) {
  if (!name) return false;
  return /^(?:Schema\.(?:Array|Struct|Record|Union|Literal|Literals|Tuple|NullOr|NullishOr|UndefinedOr|optional|optionalKey|mutable|fieldsAssign|decodeTo|is[A-Z]\w*|withDecodingDefaultKey|withDecodingDefault)|SchemaTransformation\.toLowerCase|Effect\.succeed)$/u.test(
    name,
  );
}

type Proof = {
  needs: Requirement[];
  parameter?: string;
  seen: Set<string>;
  steps: number;
};

function shadowed(expr: Oxc.Expression, p: Proof) {
  while (expr.type === "MemberExpression") expr = unwrap(expr.object);
  return expr.type === "Identifier" && expr.name === p.parameter;
}

function schemaLiteral(binding?: Binding | null) {
  const effect = effectName(binding);
  return (
    effect &&
    /^Schema\.(?:String|Number|Finite|FiniteFromString|Boolean|Unknown|Int|Null|Void|Never|BigInt|Date|DateTimeUtc)$/u.test(
      effect,
    )
  );
}

export class Constructions {
  private readonly constants: Map<string, Oxc.Expression>;
  private readonly writes = new Set<string>();
  private readonly story: boolean;
  private safe?: boolean;
  constructor(
    private readonly program: Oxc.Program,
    private readonly scope: Scope,
    file: FileFacts,
  ) {
    this.story = file.role?.role === "story";
    const body = program.body.map((n) =>
      n.type === "ExportNamedDeclaration" && n.declaration ? n.declaration : n,
    );
    this.constants = directConstants(body);
    for (const node of program.body)
      if (node.type === "ExportDefaultDeclaration" && !("id" in node.declaration))
        this.constants.set("default", node.declaration);
    scanProgram(program, [
      {
        start: program.start,
        end: program.end,
        targets: [{ refs: new Set(), writes: this.writes }],
      },
    ]);
    mutatedBindings(scope, this.writes);
  }

  private functionSummary(fn: Fn) {
    if (component(fn) && this.closed()) return { kind: "component", needs: [] } as const;
    if (this.wrapper(fn)) return { kind: "wrapper", needs: [] } as const;
    return;
  }

  summary(name: string, binding?: Binding | null) {
    if (this.writes.has(name)) return;
    const fn = binding?.callable;
    if (fn) return this.functionSummary(fn);
    const expr = this.constants.get(name);
    if (!expr || binding?.specifier || binding?.index) return;
    const proof: Proof = { needs: [], seen: new Set([name]), steps: 0 };
    const kind = this.value(unwrap(expr), proof);
    if (kind) return { kind, needs: proof.needs };
    return;
  }

  wrapped(name: string) {
    const init = this.constants.get(name);
    if (!init) return false;
    const expr = unwrap(init);
    if (expr.type !== "CallExpression" || expr.callee.type !== "Identifier") return false;
    const fn = this.scope.lookup(expr.callee.name);
    if (fn?.callable) return this.wrapper(fn.callable);
    return imported(fn) && expr.arguments.some((a) => aggregateArgument(a, this.scope));
  }

  private closed() {
    return (this.safe ??= closed(this.program));
  }

  private wrapper(fn: Fn): boolean {
    const [param] = fn.params;
    if (fn.async || fn.params.length !== 1 || param?.type !== "Identifier") return false;
    const expr = returned(fn);
    if (!expr) return false;
    const proof: Proof = { parameter: param.name, needs: [], seen: new Set(), steps: 0 };
    return !!this.value(expr, proof) && !proof.needs.length;
  }

  private value(expr: Oxc.Expression, p: Proof): Value | undefined {
    if (++p.steps > 4096 || p.seen.size > 64) return;
    const node = unwrap(expr);
    switch (node.type) {
      case "Literal":
        return "data";
      case "Identifier":
        return this.identifier(node.name, p);
      case "ArrayExpression":
        return this.array(node, p);
      case "ObjectExpression":
        return this.object(node, p);
      case "MemberExpression":
        return this.projection(node, p);
      case "CallExpression":
        return this.call(node, p);
      default:
        return;
    }
  }

  private array(node: Oxc.ArrayExpression, p: Proof): Value | undefined {
    let kind: Value = "data";
    for (const element of node.elements) {
      if (!element) continue;
      const value = this.value(element.type === "SpreadElement" ? element.argument : element, p);
      if (!value) return;
      if (value === "story") kind = value;
    }
    return kind;
  }

  private identifier(name: string, p: Proof): Value | undefined {
    if (name === p.parameter) return "data";
    if (p.parameter || p.seen.has(name) || this.writes.has(name)) return;
    const binding = this.scope.lookup(name);
    if (binding?.scalar) return "data";
    if (imported(binding)) {
      p.needs.push({ binding, expects: "data" });
      return "data";
    }
    const init = this.constants.get(name);
    if (!init) return;
    p.seen.add(name);
    const value = this.value(init, p);
    p.seen.delete(name);
    return value;
  }

  private projection(node: Oxc.MemberExpression, p: Proof): Value | undefined {
    const key = propertyName(node);
    if (!key || ["__proto__", "constructor", "prototype"].includes(key)) return;
    const parent = reference(node.object, this.scope)?.binding;
    const binding = parent && member(parent, key);
    if (schemaLiteral(binding) && !shadowed(node, p)) return "schema";
    if (p.parameter) return;
    if (binding?.scalar) return "data";
    return this.memberData(node, key, binding, p);
  }

  private memberData(
    node: Oxc.MemberExpression,
    key: string,
    binding: Binding | null | undefined,
    p: Proof,
  ): Value | undefined {
    if (imported(binding)) {
      if (key === "literals" && node.object.type === "Identifier") {
        const receiver = this.scope.lookup(node.object.name);
        if (!receiver) return;
        p.needs.push({ binding: receiver, expects: "schema" });
      } else p.needs.push({ binding, expects: "data" });
      return "data";
    }
    if (key === "literals" && this.value(node.object, p) === "schema") return "data";
    return;
  }

  private field(prop: Oxc.ObjectProperty | Oxc.ObjectMethodProperty, p: Proof): Value | undefined {
    const key = objectKey(prop);
    if (!key || key === "__proto__" || prop.kind !== "init") return;
    if (this.story && !p.parameter && this.storyField(key, prop.value, p)) return "story";
    return this.value(prop.value, p);
  }

  private object(node: Oxc.ObjectExpression, p: Proof): Value | undefined {
    let kind: Value = "data";
    for (const prop of node.properties) {
      if (prop.type === "SpreadElement") {
        if (this.value(prop.argument, p) !== "data") return;
        continue;
      }
      const value = this.field(prop, p);
      if (!value) return;
      if (value === "story") kind = "story";
    }
    return kind;
  }

  private storyField(key: string, expr: Oxc.Expression, p: Proof) {
    if (!["component", "render", "play"].includes(key)) return false;
    const ref = reference(expr, this.scope)?.binding;
    if (key === "component" && imported(ref)) {
      p.needs.push({ binding: ref, expects: "component" });
      return true;
    }
    const fn =
      expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression"
        ? expr
        : ref?.callable;
    return !!fn && this.closed() && knownStoryCallback(key, fn);
  }

  private arguments(node: Oxc.CallExpression, p: Proof) {
    for (const arg of node.arguments) {
      if (arg.type === "SpreadElement") return false;
      const kind = this.value(arg, p);
      if (!kind || kind === "story") return false;
    }
    return true;
  }

  private call(node: Oxc.CallExpression, p: Proof): Value | undefined {
    const target = unwrap(node.callee);
    if (shadowed(target, p)) return;
    const binding = reference(target, this.scope)?.binding;
    const effect = effectName(binding);
    if (effect === "Schema.makeFilter") return this.filter(node);
    if (!this.arguments(node, p)) return;
    if (schemaConstructor(effect)) return "schema";
    if (target.type === "MemberExpression") return this.method(target, p);
    if (p.parameter || target.type !== "Identifier" || this.writes.has(target.name)) return;
    return this.construct(binding, p);
  }

  private filter(node: Oxc.CallExpression) {
    const [fn] = node.arguments;
    if (node.arguments.length === 1 && knownFilter(fn, this.scope) && this.closed())
      return "schema" as const;
    return;
  }

  private method(target: Oxc.MemberExpression, p: Proof): Value | undefined {
    if (!/^(?:check|pipe|annotate)$/u.test(propertyName(target) ?? "")) return;
    const base = reference(target.object, this.scope)?.binding;
    if (imported(base)) {
      p.needs.push({ binding: base, expects: "schema" });
      return "schema";
    }
    if (this.value(target.object, p) === "schema") return "schema";
    return;
  }

  private construct(binding: Binding | null | undefined, p: Proof): Value | undefined {
    if (binding?.callable && this.wrapper(binding.callable)) return "data";
    if (imported(binding)) {
      p.needs.push({ binding, expects: "wrapper" });
      return "data";
    }
    return;
  }
}
