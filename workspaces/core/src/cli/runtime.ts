import { realpathSync } from "node:fs";
import { Effect, Clock } from "effect";
import { relative, resolve } from "node:path";
import type { IO, Services, ConfiguredCommand } from "./definitions.ts";
import { check } from "./check.ts";
import { qualifyRuntime } from "../review/index.ts";
import { sync } from "./sync.ts";
import { explain } from "./ask.ts";
import { status } from "./status.ts";
import { repository } from "./repository.ts";
import { ioError, usage } from "./io.ts";
import { checkAttributes, commandSpan, observability } from "./observability.ts";
import { render } from "./render/index.ts";
import type { Renderer } from "./progress.ts";

const run = Effect.fnUntraced(function* (
  action: ConfiguredCommand,
  io: IO,
  services: Services,
  startedMs: number,
  progress?: Renderer,
) {
  yield* qualifyRuntime();
  const cwd = yield* Effect.try({ try: () => realpathSync(io.cwd()), catch: ioError });
  const root = yield* repository(cwd);
  switch (action.cmd) {
    case "status":
      return yield* status(
        root,
        action.path ? relative(root, resolve(cwd, action.path)) : null,
        action.format !== "json",
      );
    case "sync":
      return { report: yield* sync(root, action.dryRun) };
    case "ask":
      return { report: yield* explain(root, action, services) };
    case "check":
      if (!progress) return yield* usage("No progress channel.");
      return { report: yield* check(root, action, services, progress, startedMs) };
  }
});
export function dispatch(
  action: ConfiguredCommand,
  version: string,
  io: IO,
  services: Services,
  startedMs: number,
  progress?: Renderer,
) {
  return Effect.gen(function* () {
    const result = yield* run(action, io, services, startedMs, progress);
    if (progress) yield* Effect.sync(progress.close);
    const generated = "generated" in result ? result.generated : undefined;
    if (result.report.schema === "tenet.check/3") yield* checkAttributes(result.report);
    yield* Effect.suspend(() =>
      render(result.report, action.format, io, progress?.snapshot(), generated),
    ).pipe(Effect.withSpan("tenet.cli.render", { attributes: { format: action.format } }));
    yield* Effect.annotateCurrentSpan("elapsedMs", (yield* Clock.currentTimeMillis) - startedMs);
    return result.report.exit;
  }).pipe(Effect.scoped, commandSpan(action.cmd), Effect.provide(observability(version)));
}
