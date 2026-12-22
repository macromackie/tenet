import { help } from "./help.ts";
import { bootstrap, type IO, type Exit } from "./definitions.ts";
export function quickOutput(args: readonly string[], version: string) {
  const action = bootstrap(args);
  if (action) return action.cmd === "help" ? help(action.command) : version + "\n";
  return;
}
export async function runProcess(args: readonly string[], version: string, io: IO): Promise<Exit> {
  if (process.env.TENET_ANALYSIS_WORKER === "1" && typeof process.send === "function") {
    const program = await import("./program.ts");
    return program.analysisProcess();
  }
  const output = quickOutput(args, version);
  if (output !== undefined) {
    io.out(output);
    return 0;
  }
  const program = await import("./program.ts");
  return program.runProcess(args, version, io);
}
