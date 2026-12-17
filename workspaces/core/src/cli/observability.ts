import { Cause, Effect, Exit, Layer, Logger, Metric } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp } from "effect/observability";
import type { CheckReport } from "../check/index.ts";
const commands = Metric.counter("tenet.cli.commands");
export function checkAttributes({ diagnostics, spend }: CheckReport) {
  const attributes: Record<string, number> = {};
  for (const [phase, counters] of Object.entries(diagnostics?.prePublication ?? {})) {
    for (const [name, value] of Object.entries(counters))
      attributes["check." + phase + "." + name] = value;
  }
  for (const [name, value] of Object.entries(spend)) attributes["spend." + name] = value;
  return Effect.annotateCurrentSpan(attributes);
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

export function commandSpan(name: string, attributes: Record<string, string> = {}) {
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
