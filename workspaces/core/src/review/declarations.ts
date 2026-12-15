import { Schema } from "effect";
import type { Role } from "./state.ts";
import { Assignment, Lookup, Operation, Page, Position, Search, Side } from "./protocol.ts";
import { Findings, Text } from "./submit.ts";

export function parameters(schema: Schema.Constraint) {
  return Schema.toJsonSchemaDocument(schema, { onExcessProperty: "error" }).schema;
}

// Pi expects an object at the top level. The runtime checks each variant separately.
const read = Schema.Struct({
  ...Lookup.fields,
  kind: Schema.Literals(["file", "graph", "diff"]),
  side: Schema.optionalKey(Side),
  path: Schema.optionalKey(Text),
  startLine: Schema.optionalKey(Position),
  endLine: Schema.optionalKey(Position),
  operation: Schema.optionalKey(Operation),
  input: Schema.optionalKey(Text),
  all: Schema.optionalKey(Schema.Literal(true)),
});

function submit(role: Role) {
  const outcome =
    role === "reviewer"
      ? Schema.Literals(["holds", "violated", "unverified"])
      : Schema.Literals(["confirmed", "refuted", "disputed"]);
  return parameters(
    Schema.Struct({
      ...Lookup.fields,
      outcome,
      reason: Schema.optionalKey(Text),
      summary: Schema.optionalKey(Text),
      citations: Schema.optionalKey(Findings.fields.citations),
      defects: Schema.optionalKey(Findings.fields.defects),
    }),
  );
}

export function declarations(role: Role) {
  const common = [
    {
      name: "checklist",
      description: "List assigned obligations and status, 50 per page.",
      parameters: parameters(Page),
    },
    {
      name: "read",
      description:
        "Read a file (side, path, optional line range), graph (side, operation, input), or diff (path or all).",
      parameters: parameters(read),
    },
    {
      name: "search",
      description: "Search a frozen snapshot for a literal term.",
      parameters: parameters(Search),
    },
  ];
  if (role === "coordinator")
    return [
      ...common,
      {
        name: "classify",
        description: "Suggest investigation depth only.",
        parameters: parameters(Lookup),
      },
      {
        name: "review",
        description: "Start one foreground child. Challengers always use deep.",
        parameters: parameters(Assignment),
      },
    ];
  return [
    ...common,
    {
      name: "submit",
      description:
        "Submit evidence with summary, citations and defects, or uncertainty with reason alone.",
      parameters: submit(role),
    },
  ];
}
