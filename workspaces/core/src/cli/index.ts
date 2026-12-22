import defer * as parser from "./parse.ts";
import defer * as sidecar from "./trace-sidecar.ts";

export type { Exit, CommandSpec, Option, Services } from "./definitions.ts";
export type { TraceSidecar } from "./trace-sidecar.ts";
export { commands, globals } from "./definitions.ts";
export { exits } from "./exit.ts";
export { help } from "./help.ts";
export { quickOutput, runProcess } from "./main.ts";

export const parse: typeof parser.parse = (args) => parser.parse(args);
export const readTraceSidecar: typeof sidecar.readTraceSidecar = (root, run) =>
  sidecar.readTraceSidecar(root, run);
