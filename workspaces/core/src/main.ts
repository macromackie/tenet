import { version } from "../package.json";
import { quickOutput, runProcess } from "./cli/index.ts";

const args = process.argv.slice(2);
const output = quickOutput(args, version);
if (output !== undefined) process.stdout.write(output);
else {
  void runProcess(args, version, {
    cwd: process.cwd,
    out: (text) => {
      process.stdout.write(text);
    },
    err: (text) => {
      process.stderr.write(text);
    },
  }).then((code) => {
    process.exitCode = code;
  });
}
