import { Effect } from "effect";
import type { ErrorReport } from "../check/index.ts";
import type { IO } from "./definitions.ts";
import { write } from "./io.ts";
import { clean } from "./renderer.ts";
export function failure(
  io: IO,
  json: boolean,
  error: { message: string; code?: string },
  cancelled = false,
) {
  const exit = cancelled ? 130 : 3;
  const message = cancelled
    ? "Cancelled."
    : clean(error.message || "Command failed.").slice(0, 500);
  const report: ErrorReport = {
    schema: "tenet.error/1",
    code: cancelled ? "cancelled" : (error.code ?? "operation"),
    exit,
    message,
  };
  const work = json
    ? write(io.out, JSON.stringify(report) + "\n")
    : write(io.err, "tenet · " + message + "\n");
  return work.pipe(Effect.ignore, Effect.as(report.exit));
}
