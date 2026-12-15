import { Effect } from "effect";
import type { Sealed } from "../evidence/index.ts";
import { exitCode } from "./exit.ts";
import type { Format } from "./definitions.ts";
import { CliIO } from "./io.ts";
import { render } from "./render/index.ts";

export const report = Effect.fn("tenet.cli.report")(function* (run: Sealed, format: Format) {
  const io = yield* CliIO;
  yield* io.out(render(run, format));
  return exitCode(run);
});
