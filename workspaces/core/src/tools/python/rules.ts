import { type Adapter, Position, Text } from "../diagnostics.ts";
import { Effect, Schema } from "effect";
import type { Rules, Inspection } from "../inspection.ts";

const packageBoundaries = Effect.fn("tenet.tools.packageBoundaries")(function* (check: Inspection) {
  const {
    path,
    ctx: { graph },
  } = check;
  if (!path.endsWith(".py")) return;
  const imports = check.resolved(yield* graph.imports(path));
  const owner = check.resolved(yield* graph.owner(path));
  for (const edge of imports) {
    if (!edge.to) continue;
    const target = check.resolved(yield* graph.owner(edge.to));
    const relative = edge.specifier.startsWith(".");
    const privateName = /(?:^|\.)_[^_.]/u.test(edge.specifier);
    const samePackage = owner?.manifest === target?.manifest;
    const sameDir =
      path.slice(0, path.lastIndexOf("/") + 1) === edge.to.slice(0, edge.to.lastIndexOf("/") + 1);
    if ((privateName && !sameDir) || (relative && !samePackage))
      check.fail(
        edge,
        "Import crosses a Python package boundary " + edge.specifier,
        "Private dependencies tie packages to each other's implementation.",
      );
  }
});

export const python1 = {
  "package-boundaries": [
    "file",
    "Keep relative and private imports inside their Python package.",
    packageBoundaries,
  ],
} satisfies Rules;
const Rows = Schema.fromJsonString(Schema.Array(Schema.Unknown));
const Diagnostic = Schema.Struct({
  filename: Text,
  location: Schema.Struct({ row: Position, column: Position }),
  code: Text,
  message: Text,
});

const ruff: Adapter = {
  argv: (paths) => ["ruff", "check", "--output-format", "json", "--no-fix", ...paths],
  parse({ out, report }) {
    for (const value of report.read(Rows, out.stdout) ?? []) {
      const row = report.read(Diagnostic, value);
      if (row)
        report.add({
          path: row.filename,
          line: row.location.row,
          column: row.location.column,
          code: row.code,
          message: row.message,
        });
    }
  },
};

const ty: Adapter = {
  argv: (paths) => ["ty", "check", "--output-format", "concise", ...paths],
  parse({ out, report }) {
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

export const adapters = { ruff, ty };
