import { Effect } from "effect";
import type { CheckReport } from "../check/index.ts";
import { ioError } from "./io.ts";

export type { Exit, CommandSpec, Option, Services } from "./definitions.ts";
export { commands, globals } from "./definitions.ts";
export { exits } from "./exit.ts";
export { help } from "./help.ts";
export { quickOutput, runProcess } from "./main.ts";
export { parse } from "./parse.ts";

export function renderGitHub(report: CheckReport) {
  return Effect.tryPromise({ try: () => import("./render/index.ts"), catch: ioError }).pipe(
    Effect.map(({ github }) => github(report)),
  );
}
