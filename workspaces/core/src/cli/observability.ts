import { Cause, Effect, Exit, Layer, Logger, Metric, Option, Schema, Tracer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp } from "effect/observability";
import { localTrace } from "./trace.ts";
import type { RunSpanSink } from "../storage/index.ts";

type SpanRecord = Parameters<RunSpanSink>[0];
const isJson = Schema.is(Schema.Json);
const commands = Metric.counter("tenet.cli.commands");

function outcome(
  exit: Exit.Exit<unknown, unknown>,
): Pick<SpanRecord, "status" | "errorTag" | "errorMessage"> {
  if (Exit.isSuccess(exit)) return { status: "ok", errorTag: null, errorMessage: null };
  if (Cause.hasInterruptsOnly(exit.cause))
    return { status: "interrupted", errorTag: null, errorMessage: null };
  const error = Cause.squash(exit.cause);
  const errorTag = error instanceof Error ? error.name : null;
  const errorMessage = error instanceof Error ? error.message : String(error);
  return { status: "error", errorTag, errorMessage: errorMessage.slice(0, 512) };
}

function record(span: Tracer.Span, end: bigint, exit: Exit.Exit<unknown, unknown>): SpanRecord {
  const start = span.status.startTime;
  const attributes: { [key: string]: Schema.Json } = {};
  for (const [key, value] of span.attributes)
    attributes[key] = isJson(value) ? value : "[non-JSON]";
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

// Review settles charges during interrupted session cleanup, before its span ends.
export function observeReview(sink?: RunSpanSink, detailed = false) {
  const capture = sink && localTrace(sink, record, detailed);
  let settled = 0;
  const layer = Layer.effect(
    Tracer.Tracer,
    Effect.map(Effect.tracer, (base) =>
      Tracer.make({
        span(options) {
          const span = base.span(options);
          const end = span.end.bind(span);
          span.end = (time, exit) => {
            end(time, exit);
            if (span.name === "tenet.review.session" || span.name === "tenet.review.answer") {
              const cost = span.attributes.get("cost_usd");
              if (typeof cost === "number") settled = cost;
            }
            capture?.(span, time, exit);
          };
          return span;
        },
      }),
    ),
  );
  return { layer, cost: () => settled };
}

// The store and its trace file are themselves opened inside the command span.
export function observeRun(detailed = false) {
  const pending: SpanRecord[] = [];
  let sink: RunSpanSink | undefined;
  const observer = observeReview((span) => {
    if (sink) sink(span);
    else pending.push(span);
  }, detailed);
  return {
    ...observer,
    attach(write: RunSpanSink) {
      sink = write;
      for (const span of pending) write(span);
      pending.length = 0;
    },
  };
}

export function observability(serviceVersion: string) {
  const logger = Logger.layer([Logger.tracerLogger]);
  const baseUrl = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!baseUrl) return logger;
  return Otlp.layerJson({
    baseUrl,
    resource: { serviceName: "tenet", serviceVersion },
    loggerMergeWithExisting: true,
  }).pipe(Layer.provide(FetchHttpClient.layer), Layer.provideMerge(logger));
}

export function commandSpan(name: string, attributes: SpanRecord["attributes"] = {}) {
  return <A extends number, E, R>(work: Effect.Effect<A, E, R>) =>
    work.pipe(
      Effect.onExit((exit) =>
        Effect.gen(function* () {
          let code = 3;
          if (Exit.isSuccess(exit)) code = exit.value;
          else if (Cause.hasInterrupts(exit.cause)) code = 130;
          yield* Effect.annotateCurrentSpan("exit.code", code);
          yield* Metric.update(commands, 1);
          yield* Effect.logInfo("Command finished", { command: name, code, ...attributes });
        }),
      ),
      Effect.withSpan("tenet.cli." + name, { attributes }),
    );
}
