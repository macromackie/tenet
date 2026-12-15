import { Schema } from "effect";
import { type Adapter, type Diagnostics, Position, Text } from "../diagnostics.ts";
import type { Output } from "../../contracts/index.ts";

const Span = Schema.Struct({
  file_name: Text,
  line_start: Position,
  column_start: Position,
  is_primary: Schema.optionalKey(Schema.Boolean),
});
const Diagnostic = Schema.Struct({
  level: Schema.Literals(["error", "warning"]),
  message: Text,
  code: Schema.optionalKey(Schema.NullOr(Schema.Struct({ code: Text }))),
  spans: Schema.Array(Span),
});
const Message = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      reason: Schema.Literal("compiler-message"),
      message: Schema.Union([
        Diagnostic,
        Schema.Struct({ level: Schema.Literals(["note", "help", "failure-note"]) }),
      ]),
    }),
    Schema.Struct({ reason: Schema.Literal("build-finished"), success: Schema.Boolean }),
    Schema.Struct({
      reason: Schema.Literals(["compiler-artifact", "build-script-executed"]),
      package_id: Text,
    }),
  ]),
);

function diagnostic(report: Diagnostics, message: typeof Diagnostic.Type) {
  const at = message.spans.find((span) => span.is_primary) ?? message.spans[0];
  report.add(
    at?.file_name ?? "Cargo.toml",
    at?.line_start ?? 1,
    at?.column_start ?? 1,
    message.code?.code ?? report.tool,
    message.message,
    message.level,
  );
}

export function messages(out: Output, report: Diagnostics) {
  let finished = false;
  report.lines(out.stdout, (line) => {
    if (finished) return report.malformed();
    const row = report.read(Message, line);
    if (!row) return;
    if (row.reason === "compiler-message" && "spans" in row.message)
      diagnostic(report, row.message);
    if (row.reason === "build-finished") {
      finished = true;
      if (!row.success && !report.failures.length) report.gap = "Build failed without diagnostics";
    }
  });
  if (!finished && !report.failures.length) report.gap ??= "Missing Cargo build status";
}

export const cargo: Adapter = {
  argv: () => ["cargo", "check", "--message-format=json"],
  parse: messages,
};
