import type { FailureDispatch } from "../syntax/typescript-schema.ts";
import type { Test } from "../syntax/failure-predicates.ts";

export type Step = FailureDispatch["provenance"][number];
type Origin =
  | { kind: "failure" | "text" }
  | { kind: "parameter"; owner: FlowSummary; index: number; input: string };
export type Value = {
  origin: Origin;
  text: boolean;
  trace: readonly Step[];
  predicate?: Test;
  gap?: Step;
};
export type ArgumentFlow = { argument: number; value: Value; at: Step; result: object };
type Consumer = (value: Value) => void;
type Port = { values: Map<string, Value>; consumers: Consumer[] };

export class FlowSummary {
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
  readonly dispatches = new Map<string, FailureDispatch>();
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
    const { origin } = value;
    // Proof paths can grow around a cycle. Only new input and output relationships need another visit.
    const input = origin.kind === "parameter" ? [origin.owner.id, origin.index, origin.input] : [];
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
    const { origin, gap, predicate, trace } = value;
    if (origin.kind === "parameter") {
      this.send(origin.owner.dispatchesTextFrom.getOrInsert(origin.index, {}), value);
    } else if (gap) {
      this.gaps.add(
        `${gap.path}:${gap.line}:${gap.column} unresolved failure dispatch via ${gap.label}`,
      );
    } else if (predicate) {
      this.dispatches.getOrInsert(signature(value), { ...predicate, provenance: trace });
    }
  }

  returned(owner: FlowSummary, value: Value) {
    const { origin } = value;
    const result =
      origin.kind === "parameter" && origin.owner === owner
        ? owner.returnsTextFrom.getOrInsert(origin.index, {})
        : owner.independentReturn;
    this.send(result, value);
  }

  invoke(target: FlowSummary, call: ArgumentFlow) {
    const { value, argument: index, at, result } = call;
    const param = target.parameters[index];
    if (!param) return;
    const input = signature(value);
    const resume = (next: Consumer) => (output: Value) => {
      if (output.origin.kind !== "parameter" || output.origin.input !== input) return;
      next({ ...output, origin: value.origin, trace: [...value.trace, at, ...output.trace] });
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
      ...value,
      origin: { kind: "parameter", index, owner: target, input },
      trace: [],
    });
  }
}
