import type { CallExpression, Expression, ParamPattern } from "oxc-parser";
import type { FailureDispatch } from "./decode.ts";
import {
  parameter,
  retryContexts,
  textMethod,
  type Implementation,
  type Test,
} from "./failure-tests.ts";
import { lexicalBindings } from "./lifecycle.ts";
import { callable } from "./function-shapes.ts";
import { importedCallable, schemaPredicate } from "./data.ts";
import { objectKey } from "./references.ts";
import { unwrap } from "./typescript.ts";
import type { Syntax } from "./typescript-facts.ts";

type Dispatch = typeof FailureDispatch.Type;
type Step = Dispatch["provenance"][number];
type Origin =
  | { kind: "failure" | "text" }
  | { kind: "parameter"; owner: FlowSummary; index: number; input: string };
type Value = {
  source: Origin;
  text: boolean;
  trace: readonly Step[];
  predicate?: Test;
  gap?: Step;
};
type ArgumentFlow = { argument: number; source: Value; at: Step; result: object };
type Consumer = (value: Value) => void;
type Port = { values: Map<string, Value>; consumers: Consumer[] };

class FlowSummary {
  readonly parameters: object[] = [];
  readonly returnsTextFrom = new Map<number, object>();
  readonly dispatchesTextFrom = new Map<number, object>();
  readonly independentReturn = {};
  constructor(readonly id: number) {}
}

function signature(value: Value) {
  const site = value.predicate ?? value.gap;
  return site ? JSON.stringify([site.path, site.line, site.column]) : String(value.text);
}

type Import = {
  at: Step;
  specifier: string;
  name: string;
  link: (target?: FlowSummary) => void;
};

export class FailureFlow {
  readonly imports: Import[] = [];
  readonly structured = new FlowSummary(-1);
  readonly gaps = new Set<string>();
  readonly dispatches = new Map<string, Dispatch>();
  private readonly functions = new Map<object, FlowSummary>();
  private readonly ports = new Map<object, Port>();
  private readonly queue: (() => void)[] = [];

  summary(fn: object) {
    return this.functions.getOrInsertComputed(fn, () => new FlowSummary(this.functions.size));
  }

  private port(key: object) {
    return this.ports.getOrInsertComputed(key, () => ({ values: new Map(), consumers: [] }));
  }

  send(key: object, value: Value) {
    const { source } = value;
    // Proof paths can grow around a cycle. Only new input and output relationships need another visit.
    const input = source.kind === "parameter" ? [source.owner.id, source.index, source.input] : [];
    const id = JSON.stringify([input, signature(value)]);
    const port = this.port(key);
    if (port.values.has(id)) return;
    port.values.set(id, value);
    for (const consume of port.consumers) this.queue.push(() => consume(value));
  }

  watch(key: object, consume: Consumer) {
    const port = this.port(key);
    port.consumers.push(consume);
    for (const value of port.values.values()) this.queue.push(() => consume(value));
  }

  drain() {
    for (const run of this.queue) run();
    this.queue.length = 0;
  }

  dispatch(value: Value) {
    const { source, gap, predicate, trace } = value;
    if (source.kind === "parameter") {
      this.send(source.owner.dispatchesTextFrom.getOrInsert(source.index, {}), value);
    } else if (gap) {
      this.gaps.add(
        `${gap.path}:${gap.line}:${gap.column} unresolved failure dispatch via ${gap.label}`,
      );
    } else if (predicate) {
      this.dispatches.getOrInsert(signature(value), { ...predicate, provenance: trace });
    }
  }

  returned(owner: FlowSummary, value: Value) {
    const { source } = value;
    const result =
      source.kind === "parameter" && source.owner === owner
        ? owner.returnsTextFrom.getOrInsert(source.index, {})
        : owner.independentReturn;
    this.send(result, value);
  }

  invoke(target: FlowSummary, call: ArgumentFlow) {
    const { source, argument: index, at, result } = call;
    const param = target.parameters[index];
    if (!param) return;
    const input = signature(source);
    const resume = (next: Consumer) => (output: Value) => {
      if (output.source.kind !== "parameter" || output.source.input !== input) return;
      next({ ...output, source: source.source, trace: [...source.trace, at, ...output.trace] });
    };
    this.watch(
      target.returnsTextFrom.getOrInsert(index, {}),
      resume((v) => this.send(result, v)),
    );
    this.watch(
      target.dispatchesTextFrom.getOrInsert(index, {}),
      resume((v) => this.dispatch(v)),
    );
    this.send(param, {
      ...source,
      source: { kind: "parameter", index, owner: target, input },
      trace: [],
    });
  }
}

export class FailureModule {
  readonly bindings;
  readonly retries = new WeakSet<Implementation>();
  readonly retry = retryContexts(this.retries);
  readonly stack: Implementation[] = [];

  constructor(
    readonly flow: FailureFlow,
    readonly syntax: Syntax,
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
      const origin = value.source.kind === "parameter" ? value.source : ({ kind: "text" } as const);
      this.flow.send(output, { ...value, source: origin, text: true, trace: [...value.trace, at] });
    });
  }
  bind(param: ParamPattern, input: object, failure: boolean): void {
    if (param.type === "AssignmentPattern") return this.bind(param.left, input, failure);
    if (param.type === "TSParameterProperty") return this.bind(param.parameter, input, failure);
    const name = param.type === "Identifier" ? param.name : "failure";
    if (this.seed && failure)
      this.flow.send(input, {
        source: { kind: "failure" },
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
        if (target && !(target === this.flow.structured && edge.source.text))
          this.flow.invoke(target, edge);
        else this.flow.send(node, { ...edge.source, gap: at });
      }
      pending.length = 0;
    };
    for (const [argument, arg] of node.arguments.entries()) {
      if (arg.type === "SpreadElement") break;
      this.flow.watch(this.slot(arg), (value) => {
        pending.push({ argument, source: value, at, result: node });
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
