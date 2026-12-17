import { Effect, Layer } from "effect";
import { Progress, driver, problem } from "../check/index.ts";
import { storageLayer } from "../storage/index.ts";
import { qualifyRuntime, reviewLayer, reviewProviderLayer, scanArchive } from "../review/index.ts";
import { ProbeLive, defaults } from "../tools/index.ts";
import { SandboxLive } from "../sandbox/index.ts";
import type { Command, Services } from "./definitions.ts";
import type { Renderer } from "./progress.ts";
import { reviewOptions } from "./review.ts";
function progressLayer(io: Pick<Renderer, "emit">) {
  return Layer.succeed(Progress, {
    emit: (doc) =>
      Effect.try({ try: () => io.emit(doc), catch: () => problem("Cannot write progress") }),
  });
}
export const check = Effect.fn("tenet.cli.verify")(function* (
  root: string,
  action: Extract<Command, { cmd: "check" }>,
  services: Services,
  progress: Renderer,
  startedMs: number,
) {
  yield* qualifyRuntime();
  const options = services.options ?? (yield* reviewOptions());
  const layers = Layer.mergeAll(
    ProbeLive.pipe(Layer.provide(services.sandbox ?? SandboxLive)),
    storageLayer(root, scanArchive, { fresh: action.fresh }),
    reviewLayer(options).pipe(Layer.provide(reviewProviderLayer(services.provider))),
    progressLayer(progress),
  );
  const { base, scope, fresh } = action;
  return yield* driver({ root, base, scope, fresh, limits: defaults }, startedMs).pipe(
    Effect.provide(layers),
  );
});
