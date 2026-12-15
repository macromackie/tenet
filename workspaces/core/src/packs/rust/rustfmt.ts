import type { Adapter } from "../diagnostics.ts";

export const rustfmt: Adapter = {
  argv: (paths) => ["rustfmt", "--check", "--files-with-diff", ...paths],
  parse(out, report) {
    report.different(out.stdout, /\.rs$/u);
  },
};
