import { version } from "../package.json";
import { runProcess } from "./cli/index.ts";
process.exitCode = await runProcess(process.argv.slice(2), version, {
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
