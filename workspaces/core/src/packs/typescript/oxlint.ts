import { Schema } from "effect";
import { type Adapter, type Diagnostics, Position, Text } from "../diagnostics.ts";

const Report = Schema.fromJsonString(
  Schema.Struct({
    diagnostics: Schema.Array(Schema.Unknown),
    number_of_files: Schema.optionalKey(Schema.Unknown),
  }),
);
const Diagnostic = Schema.Struct({
  filename: Text,
  code: Text,
  message: Text,
  severity: Schema.Literals(["warning", "error"]),
  labels: Schema.NonEmptyArray(
    Schema.Struct({ span: Schema.Struct({ line: Position, column: Position }) }),
  ),
});

function document(output: string, report: Diagnostics) {
  const start = output.indexOf("{");
  if (start < 0) return report.malformed();
  const prefix = output.slice(0, start).trim();
  if (prefix)
    report.gap = prefix.startsWith("No files found") ? prefix : "Unexpected Oxlint prefix";
  let depth = 0;
  const json = output.slice(start);
  for (const token of json.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/gu)) {
    if (token[0] === "{") depth++;
    if (token[0] === "}") depth--;
    if (depth !== 0) continue;
    const end = token.index + 1;
    if (json.slice(end).trim()) report.gap ??= "Unexpected output after Oxlint report";
    return report.read(Report, json.slice(0, end));
  }
  return report.malformed();
}

export const oxlint: Adapter = {
  argv(paths, config) {
    const options = config ? ["--config", config] : [];
    return ["oxlint", "--format", "json", "--deny-warnings", ...options, ...paths];
  },
  parse(out, report) {
    const data = document(out.stdout, report);
    if (!data) return;
    for (const value of data.diagnostics) {
      const row = report.read(Diagnostic, value);
      if (!row) continue;
      const { line, column } = row.labels[0].span;
      report.add(row.filename, line, column, row.code, row.message, row.severity);
    }
    if (data.number_of_files === 0) report.gap ??= "Oxlint checked no files";
    else if (data.number_of_files !== undefined) report.read(Position, data.number_of_files);
  },
};
