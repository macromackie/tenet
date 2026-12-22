import { Effect, Layer } from "effect";
import { Progress, driver, problem } from "../check/index.ts";
import { SandboxLive } from "../sandbox/index.ts";
import { storageLayer } from "../storage/index.ts";
import { reviewLayer, reviewProviderLayer, scanArchive } from "../review/index.ts";
import { ProbeLive, defaults } from "../tools/index.ts";
import { isolatedAnalysisLayer } from "./analysis-client.ts";
import type { ConfiguredCommand, Services } from "./definitions.ts";
import { tracePublication } from "./trace-sidecar.ts";
import type { Renderer } from "./progress.ts";
function progressLayer(io: Pick<Renderer, "emit">) {
  return Layer.succeed(Progress, {
    emit: (doc) =>
      Effect.try({ try: () => io.emit(doc), catch: () => problem("Cannot write progress") }),
  });
}
export const check = Effect.fn("tenet.cli.verify")(function* (
  root: string,
  action: Extract<ConfiguredCommand, { cmd: "check" }>,
  services: Services,
  progress: Renderer,
  startedMs: number,
) {
  const analysis = services.provider?.stream
    ? ProbeLive.pipe(Layer.provide(services.sandbox ?? SandboxLive))
    : isolatedAnalysisLayer(root, services);
  const layers = Layer.mergeAll(
    analysis,
    storageLayer(root, scanArchive, { fresh: action.fresh }),
    reviewLayer(action.options).pipe(Layer.provide(reviewProviderLayer(services.provider))),
    progressLayer(progress),
  );
  const { base, scope, fresh } = action;
  return yield* driver(
    {
      root,
      base,
      scope,
      fresh,
      limits: defaults,
      ...(action.reply ? { reply: action.reply } : {}),
    },
    startedMs,
  ).pipe(tracePublication(root, startedMs), Effect.provide(layers));
});
