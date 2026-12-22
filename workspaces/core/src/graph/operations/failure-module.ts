import type { CallExpression, Expression, ParamPattern } from "oxc-parser";
import {
  parameter,
  retryContexts,
  textMethod,
  type Implementation,
} from "../syntax/failure-predicates.ts";
import { lexicalBindings } from "./lexical-bindings.ts";
import { callable } from "./function-shapes.ts";
import { importedCallable, schemaPredicate } from "./variable-bindings.ts";
import { objectKey } from "../syntax/expression-references.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import type { Step, Value, ArgumentFlow, FlowSummary, FailureFlow } from "./failure-flow.ts";

export class FailureModule {
  readonly bindings;
  readonly retries = new WeakSet<Implementation>();
  readonly retry = retryContexts(this.retries);
  readonly stack: Implementation[] = [];

  constructor(
    readonly flow: FailureFlow,
    readonly syntax: ScopedProgram,
    readonly seed: boolean,
  ) {
    this.bindings = lexicalBindings(syntax);
  }

  step(node: { start: number }, label: string) {
    return { ...this.syntax.source.at(node.start), label };
  }
  slot(node: Expression) {
    const value = unwrap(node);
    return value.type === "Identifier" ? this.bindings.key(value) : value;
  }
  field(input: object, output: object, at: Step) {
    this.flow.watch(input, (value) => {
      if (value.text || value.predicate) return;
      const origin = value.origin.kind === "parameter" ? value.origin : ({ kind: "text" } as const);
      this.flow.send(output, { ...value, origin, text: true, trace: [...value.trace, at] });
    });
  }
  bind(param: ParamPattern, input: object, failure: boolean): void {
    if (param.type === "AssignmentPattern") return this.bind(param.left, input, failure);
    if (param.type === "TSParameterProperty") return this.bind(param.parameter, input, failure);
    const name = param.type === "Identifier" ? param.name : "failure";
    if (this.seed && failure)
      this.flow.send(input, {
        origin: { kind: "failure" },
        text: false,
        trace: param.type === "Identifier" ? [] : [this.step(param, name)],
      });
    if (param.type === "Identifier") {
      const id = this.bindings.key(param);
      if (!this.bindings.mutable.has(id))
        this.flow.watch(input, (v) =>
          this.flow.send(id, { ...v, trace: [...v.trace, this.step(param, name)] }),
        );
    } else if (param.type === "ObjectPattern") {
      this.destructure(param, input);
    }
  }
  destructure(param: Extract<ParamPattern, { type: "ObjectPattern" }>, input: object) {
    for (const prop of param.properties) {
      if (prop.type !== "Property") continue;
      const property = objectKey(prop);
      if (property !== "message" && property !== "reason") continue;
      this.field(input, prop, this.step(prop, property));
      this.bind(prop.value, prop, false);
    }
  }
  predicate(node: Expression, kind: string, value: Value) {
    const { source } = this.syntax;
    const at = this.step(node, kind);
    const test = { ...source.at(node.start), identity: source.occurrence(node), predicate: kind };
    return { ...value, predicate: test, trace: [...value.trace, at] };
  }
  compare(expr: Expression, node: Expression, kind?: string) {
    const { source } = this.syntax;
    const forwards = ["ConditionalExpression", "AwaitExpression", "LogicalExpression"].includes(
      node.type,
    );
    this.flow.watch(this.slot(expr), (value) => {
      const { predicate } = value;
      // The direct rule anchors a method compared to a boolean at the entire comparison.
      if (
        predicate &&
        node.type === "BinaryExpression" &&
        expr.type === "CallExpression" &&
        predicate.identity === source.occurrence(expr)
      ) {
        const test = { ...predicate, ...source.at(node.start), identity: source.occurrence(node) };
        this.flow.send(node, { ...value, predicate: test });
      } else if (predicate || value.gap || forwards) this.flow.send(node, value);
      else if (kind && value.text) this.flow.send(node, this.predicate(node, kind, value));
    });
  }
  test(node: Expression, discriminant = false) {
    this.flow.watch(this.slot(node), (value) => {
      if (value.predicate || value.gap)
        this.flow.dispatch({ ...value, trace: [...value.trace, this.step(node, "decision")] });
      else if (value.text && discriminant)
        this.flow.dispatch(this.predicate(node, "switch", value));
    });
  }
  returned(expr: Expression) {
    const fn = this.stack.at(-1);
    if (!fn) return;
    if (this.retries.has(fn) || /^(?:shouldRetry|retry|retryIf)$/iu.test(fn.id?.name ?? ""))
      this.test(expr);
    this.flow.watch(this.slot(expr), (value) => this.flow.returned(this.flow.summary(fn), value));
  }
  enter(fn: Implementation) {
    this.stack.push(fn);
    const summary = this.flow.summary(fn);
    for (const param of fn.params) {
      if (param.type === "Identifier" && param.name === "this") continue;
      const input = {};
      summary.parameters.push(input);
      this.bind(param, input, parameter(param));
    }
    if (fn.body && fn.body.type !== "BlockStatement") this.returned(fn.body);
  }
  call(node: CallExpression) {
    const { scopes } = this.syntax;
    const { resolve } = this.bindings;
    this.retry.CallExpression?.(node);
    const method = textMethod(node, resolve);
    if (method) {
      this.flow.watch(this.slot(method.input), (value) => {
        if (!value.text || value.predicate) return;
        if (method.predicate) this.flow.send(node, this.predicate(node, method.name, value));
        else
          this.flow.send(node, { ...value, trace: [...value.trace, this.step(node, method.name)] });
      });
      return;
    }
    const callee = resolve(node.callee);
    let target = this.summary(callee);
    const binding = importedCallable(callee, scopes, resolve);
    const pending: ArgumentFlow[] = [];
    const label = node.callee.type === "Identifier" ? node.callee.name : "indirect call";
    const at = this.step(node, label);
    if (target) this.flow.watch(target.independentReturn, (v) => this.flow.send(node, v));
    const link = (summary?: FlowSummary) => {
      target = summary;
      for (const edge of pending) {
        if (target && !(target === this.flow.structured && edge.value.text))
          this.flow.invoke(target, edge);
        else this.flow.send(node, { ...edge.value, gap: at });
      }
      pending.length = 0;
    };
    for (const [argument, arg] of node.arguments.entries()) {
      if (arg.type === "SpreadElement") break;
      this.flow.watch(this.slot(arg), (value) => {
        pending.push({ argument, value, at, result: node });
        if (target || !binding?.specifier) link(target);
        else if (pending.length === 1)
          this.flow.imports.push({ at, specifier: binding.specifier, name: binding.name, link });
      });
    }
  }
  private summary(expr: Expression) {
    if (callable(expr)) return this.flow.summary(expr);
    if (schemaPredicate(expr, this.syntax.scopes, this.bindings.resolve))
      return this.flow.structured;
    return;
  }
  exported(name: string) {
    const expr = this.bindings.exported(name);
    return expr && this.summary(expr);
  }
}
