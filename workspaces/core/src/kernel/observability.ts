import { Cause, Effect, Exit, Layer, Logger, Metric, Option, Schema, Tracer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp } from "effect/observability";

export const queriesTotal = Metric.counter("tenet.kernel.queries.total");
export const queriesReusedTotal = Metric.counter("tenet.kernel.queries.reused.total");
export const queryDurationMs = Metric.histogram("tenet.kernel.query.duration.ms", {
  boundaries: [0.1, 1, 5, 10, 50, 100, 500, 1000, 5000, 30000],
});

const nanos = Schema.String.check(Schema.isPattern(/^\d+$/));
export const SpanRecord = Schema.Struct({
  traceId: Schema.String,
  spanId: Schema.String,
  parentSpanId: Schema.NullOr(Schema.String),
  name: Schema.String,
  kind: Schema.Literals(["internal", "server", "client", "producer", "consumer"]),
  startTimeNs: nanos,
  endTimeNs: nanos,
  durationMs: Schema.Finite,
  status: Schema.Literals(["ok", "error", "interrupted"]),
  attributes: Schema.JsonObject,
  errorTag: Schema.NullOr(Schema.String),
  errorMessage: Schema.NullOr(Schema.String),
});
export type SpanRecord = typeof SpanRecord.Type;

const encode = Schema.encodeSync(Schema.fromJsonString(SpanRecord));
export function encodeSpanLine(span: SpanRecord): string {
  return encode(span) + "\n";
}

function outcome(
  exit: Exit.Exit<unknown, unknown>,
): Pick<SpanRecord, "status" | "errorTag" | "errorMessage"> {
  if (Exit.isSuccess(exit)) return { status: "ok", errorTag: null, errorMessage: null };
  if (Cause.hasInterruptsOnly(exit.cause)) {
    return { status: "interrupted", errorTag: null, errorMessage: null };
  }
  const error = Cause.squash(exit.cause);
  let errorTag = error instanceof Error ? error.name : null;
  if (typeof error === "object" && error && "_tag" in error && typeof error._tag === "string") {
    errorTag = error._tag;
  }
  const errorMessage = error instanceof Error ? error.message : Cause.pretty(exit.cause);
  return { status: "error", errorTag, errorMessage };
}

const isJson = Schema.is(Schema.Json);

function record(span: Tracer.Span, end: bigint, exit: Exit.Exit<unknown, unknown>): SpanRecord {
  const start = span.status.startTime;
  const attributes = Object.fromEntries(
    Array.from(span.attributes, ([k, v]): [string, Schema.Json] => [
      k,
      isJson(v) ? v : "[non-JSON]",
    ]),
  );
  return {
    traceId: span.traceId,
    spanId: span.spanId,
    parentSpanId: Option.isSome(span.parent) ? span.parent.value.spanId : null,
    name: span.name,
    kind: span.kind,
    startTimeNs: String(start),
    endTimeNs: String(end),
    durationMs: Number(end - start) / 1e6,
    attributes,
    ...outcome(exit),
  };
}

type Sink = (span: SpanRecord) => void;

export function makeJsonlTracerLayer(onSpan: Sink) {
  return Layer.effect(
    Tracer.Tracer,
    Effect.map(Effect.tracer, (base) =>
      Tracer.make({
        span(options) {
          // Observe the exporter’s own span so both sinks receive the same IDs.
          const span = base.span(options);
          const end = span.end.bind(span);
          span.end = (time, exit) => {
            end(time, exit);
            onSpan(record(span, time, exit));
          };
          return span;
        },
      }),
    ),
  );
}

export function makeObservabilityLayer(options: {
  serviceName: string;
  serviceVersion: string;
  onSpan?: Sink;
  otlpEndpoint?: string;
}) {
  const { serviceName, serviceVersion, onSpan } = options;
  const logger = Logger.layer([Logger.withConsoleError(Logger.formatJson)]);
  const baseUrl = options.otlpEndpoint?.trim();
  if (!baseUrl) return onSpan ? Layer.merge(logger, makeJsonlTracerLayer(onSpan)) : logger;

  const exporter = Otlp.layerJson({
    baseUrl,
    resource: { serviceName, serviceVersion },
    loggerMergeWithExisting: true,
  }).pipe(Layer.provide(FetchHttpClient.layer), Layer.provideMerge(logger));
  return onSpan ? makeJsonlTracerLayer(onSpan).pipe(Layer.provideMerge(exporter)) : exporter;
}
