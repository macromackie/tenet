import { Clock, Effect, Exit, Option, Schema as S, Tracer } from "effect";
import {
  NOOP_TELEMETRY_CONTEXT,
  type SpanOptions,
  type SpanLink,
  type TelemetryContext,
  type TelemetryPropagation,
  type TelemetrySpan,
} from "@earendil-works/pi-telemetry";
import { ReviewMetrics, attributes } from "./metrics.ts";

const events = new Set([
  "pi.durable.entry",
  "pi.durable.report",
  "pi.durable.submission",
  "pi.durable.checkpoint",
  "pi.durable.replay",
]);
const Carrier = S.Struct({
  traceId: S.String.check(S.isPattern(/^(?!0{32}$)[0-9a-f]{32}$/u)),
  spanId: S.String.check(S.isPattern(/^(?!0{16}$)[0-9a-f]{16}$/u)),
});
const carrier = S.decodeUnknownOption(Carrier, { onExcessProperty: "error" });

class Bridge {
  private readonly parents = new WeakMap<TelemetryContext, Tracer.AnySpan>();
  readonly root: TelemetryContext;
  constructor(
    readonly metrics: ReviewMetrics,
    parent?: Tracer.AnySpan,
  ) {
    this.root = this.context(parent);
  }
  private readonly propagation: TelemetryPropagation = {
    inject: (context) => {
      const span = this.parents.get(context);
      return Option.getOrUndefined(carrier({ traceId: span?.traceId, spanId: span?.spanId }));
    },
    extract: (raw) => {
      const found = carrier(raw);
      return Option.isSome(found) ? this.context(Tracer.externalSpan(found.value)) : this.root;
    },
  };
  private context(parent?: Tracer.AnySpan): TelemetryContext {
    const context: TelemetryContext = {
      propagation: this.propagation,
      metrics: this.metrics,
      startSpan: (options, callback) => this.start(parent, options, callback),
    };
    if (parent) this.parents.set(context, parent);
    return context;
  }
  private async start<T>(
    parent: Tracer.AnySpan | undefined,
    options: SpanOptions,
    callback: (span: TelemetrySpan) => T | Promise<T>,
  ): Promise<T> {
    const { name } = options;
    if (name !== "pi.durable.phase" && name !== "pi.durable.submit")
      return NOOP_TELEMETRY_CONTEXT.startSpan({ name: "other" }, (span) =>
        callback({ ...span, ...this.context(parent) }),
      );
    const span = this.metrics.observe(
      Effect.makeSpan(name, { parent, attributes: attributes(options.attributes) }),
    );
    let failed = false;
    const child = this.child(span, () => {
      failed = true;
    });
    for (const link of options.links?.slice(0, 8) ?? []) child.addLink(link);
    const end = (error: boolean) => {
      const outcome = error || failed ? Exit.fail("Pi operation failed") : Exit.void;
      this.metrics.observe(Effect.map(Clock.currentTimeNanos, (now) => span?.end(now, outcome)));
    };
    return Promise.resolve()
      .then(() => callback(child))
      .then(
        (value) => {
          end(false);
          return value;
        },
        (error) => {
          end(true);
          return Promise.reject(error);
        },
      );
  }
  private child(span: Tracer.Span | undefined, fail: () => void): TelemetrySpan {
    let eventCount = 0;
    let linkCount = 0;
    const metrics = this.metrics;
    const addLink = (link: SpanLink) => {
      const target = this.parents.get(link.context);
      if (!target || ++linkCount > 8) return;
      metrics.observe(
        Effect.sync(() =>
          span?.addLinks([{ span: target, attributes: attributes(link.attributes) }]),
        ),
      );
    };
    const child: TelemetrySpan = {
      ...this.context(span),
      addLink,
      addEvent(name, raw) {
        if (!events.has(name)) return;
        if (name === "pi.durable.entry") metrics.entry(raw?.["entry.kind"]);
        if (++eventCount > 32) return;
        metrics.observe(
          Effect.map(Clock.currentTimeNanos, (now) => span?.event(name, now, attributes(raw))),
        );
      },
      setAttributes(raw) {
        metrics.observe(
          Effect.sync(() => {
            for (const [key, value] of Object.entries(attributes(raw))) span?.attribute(key, value);
          }),
        );
      },
      setStatus(status) {
        if (status.status === "error") fail();
      },
    };
    if (span) this.parents.set(child, span);
    return child;
  }
}

export const reviewTelemetry = Effect.fnUntraced(function* (resumed = false) {
  const metrics = new ReviewMetrics(yield* Effect.context<never>(), resumed);
  const parent = Option.getOrUndefined(yield* Effect.option(Effect.currentParentSpan));
  const bridge = new Bridge(metrics, parent);
  return {
    telemetry: bridge.root,
    diagnostics: () => metrics.snapshot(),
    onLength: () => metrics.count("lengthTruncations"),
    onReportRejected: () => metrics.count("reportRejections"),
    active: () => metrics.active,
    delivery: (kind: "spills" | "retrievals") => metrics.delivery(kind),
  };
});
