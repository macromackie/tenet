import { help } from "./help.ts";
import { bootstrap, type Exit, type IO } from "./definitions.ts";

export function quickOutput(args: readonly string[], version: string) {
  const action = bootstrap(args);
  if (action) return action.cmd === "help" ? help(action.command) : version + "\n";
  return undefined;
}

export async function runProcess(args: readonly string[], version: string, io: IO): Promise<Exit> {
  const { runProcess: run } = await import("./program.ts");
  return run(args, version, io);
}
