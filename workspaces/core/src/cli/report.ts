import { Effect } from "effect";
import type { RenderInput } from "./render/preview.ts";
import { exitCode } from "./exit.ts";
import type { Format } from "./definitions.ts";
import { CliIO } from "./io.ts";
import { render } from "./render/index.ts";

export const report = Effect.fn("tenet.cli.report")(function* (run: RenderInput, format: Format) {
  const io = yield* CliIO;
  yield* io.out(render(run, format));
  return exitCode(run);
});
