import { Effect } from "effect";
import { expand } from "../evidence/index.ts";
import type { RenderInput } from "./render/preview.ts";
import { exitCode } from "./exit.ts";
import type { Format } from "./definitions.ts";
import { CliIO } from "./io.ts";
import { render } from "./render/index.ts";

export const report = Effect.fn("tenet.cli.report")(function* (
  run: RenderInput,
  format: Format,
  includeExcluded = false,
) {
  const io = yield* CliIO;
  const report = includeExcluded ? expand(run) : run.report;
  const view = report === run.report ? run : { ...run, report, bytes: JSON.stringify(report) };
  yield* io.out(render(view, format));
  return exitCode(run);
});
