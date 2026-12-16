import type { Adapter } from "../diagnostics.ts";

export const ty: Adapter = {
  argv: (paths) => ["ty", "check", "--output-format", "concise", ...paths],
  parse(out, report) {
    if (!out.stdout.trim() && !out.stderr.trim()) report.malformed();
    report.lines(out.stdout + "\n" + out.stderr, (line) => {
      if (
        line === "All checks passed!" ||
        (/^Found \d+ diagnostics?$/u.test(line) && report.failures.length)
      )
        return;
      const match =
        /^(.+):(\d+):(\d+):\s*(?:(error|warning)(?:\[|:?\s+))?([\w-]+)\]?:?\s+(.+)$/u.exec(line);
      if (!match) return report.malformed();
      const [, path, row, column, level, code, message] = match;
      report.add({
        path,
        line: Number(row),
        column: Number(column),
        code,
        message,
        severity: level === "warning" ? "warning" : "error",
      });
    });
  },
};
