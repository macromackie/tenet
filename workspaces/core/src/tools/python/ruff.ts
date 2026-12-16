import { Schema } from "effect";
import { type Adapter, Position, Text } from "../diagnostics.ts";

const Rows = Schema.fromJsonString(Schema.Array(Schema.Unknown));
const Diagnostic = Schema.Struct({
  filename: Text,
  location: Schema.Struct({ row: Position, column: Position }),
  code: Text,
  message: Text,
});

export const ruff: Adapter = {
  argv: (paths) => ["ruff", "check", "--output-format", "json", "--no-fix", ...paths],
  parse(out, report) {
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
