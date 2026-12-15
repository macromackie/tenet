import type { Adapter } from "../diagnostics.ts";

export const tsc: Adapter = {
  argv(paths, config) {
    const inputs = config ? ["--project", config] : paths;
    return ["tsc", "--noEmit", "--pretty", "false", ...inputs];
  },
  parse: function parseTsc7(out, report) {
    report.lines(out.stdout + "\n" + out.stderr, (line) => {
      if (/^\s/u.test(line) && report.failures.length) return;
      const match = /^(?:(.+)\((\d+),(\d+)\): )?error (TS\d+): (.+)$/u.exec(line);
      if (!match) return report.malformed();
      const [, path, row, column, code, message] = match;
      report.add(path ?? "tsconfig.json", Number(row ?? 1), Number(column ?? 1), code, message);
    });
  },
};
