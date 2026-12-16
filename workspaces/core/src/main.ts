import { version } from "../package.json";
import { quickOutput, runProcess } from "./cli/index.ts";
const args = process.argv.slice(2);
const output = quickOutput(args, version);
if (output !== undefined) process.stdout.write(output);
else
  process.exitCode = await runProcess(args, version, {
    cwd: process.cwd,
    tty: !!process.stderr.isTTY,
    columns: () => process.stderr.columns,
    rows: () => process.stderr.rows,
    out: (text) => {
      process.stdout.write(text);
    },
    err: (text) => {
      process.stderr.write(text);
    },
  });
