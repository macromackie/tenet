import { Effect, Schema } from "effect";
import type { ToolExecutionResult } from "@earendil-works/pi-durable";
import { Obligation } from "../contracts/index.ts";
import { decode, ReviewToolError } from "./errors.ts";
import { Text } from "./submit.ts";

export const Position = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2147483647 }));
export const Side = Schema.Literals(["base", "head"]);
const id = Obligation.fields.id;
export const Tier = Schema.Literals(["fast", "standard", "deep"]);
export type Tier = typeof Tier.Type;
export const Page = Schema.Struct({ page: Schema.optionalKey(Position) });
export const Lookup = Schema.Struct({ id });
export const Search = Schema.Struct({ id, side: Side, term: Text });
export const Assignment = Schema.Struct({
  id,
  role: Schema.Literals(["reviewer", "challenger"]),
  tier: Schema.optionalKey(Tier),
});
export const Operation = Schema.Literals([
  "facts",
  "imports",
  "reverse",
  "references",
  "implementations",
  "owner",
  "components",
  "runtimeComponents",
]);
export const Read = Schema.Union([
  Schema.Struct({
    id,
    kind: Schema.Literal("file"),
    side: Side,
    path: Text,
    startLine: Schema.optionalKey(Position),
    endLine: Schema.optionalKey(Position),
  }),
  Schema.Struct({
    id,
    kind: Schema.Literal("graph"),
    side: Side,
    input: Text,
    operation: Operation,
  }),
  Schema.Struct({ id, kind: Schema.Literal("diff"), path: Text }),
  Schema.Struct({ id, kind: Schema.Literal("diff"), all: Schema.Literal(true) }),
]);
export const Status = Schema.Literals([
  "holds",
  "violated",
  "excluded",
  "unverified",
  "open",
  "reassess",
  "proposed",
]);
export const ChildResult = Schema.Struct({ id, status: Status });
export const Checklist = Schema.Array(Schema.Struct({ ...Obligation.fields, status: Status }));
export const Routing = Schema.Struct({ depth: Tier });
export const FileResult = Schema.Struct({
  side: Side,
  path: Text,
  digest: id,
  totalLines: Schema.Natural,
  lines: Schema.Array(Schema.Struct({ line: Position, text: Schema.String })),
});
export const Wording = Schema.Array(
  Schema.Struct({
    side: Side,
    path: Text,
    id: Text,
    digest: id,
    body: Schema.String,
    startLine: Position,
    endLine: Position,
    startByte: Schema.Natural,
    endByte: Schema.Natural,
  }),
);
const gaps = Schema.Array(Schema.String);
export const SearchResult = Schema.Struct({
  value: Schema.Array(Schema.Struct({ path: Text, line: Position, column: Position })),
  gaps,
});
export const GraphResult = Schema.Struct({ value: Schema.Json, gaps });
export const DiffResult = Schema.Struct({ value: Schema.String, gaps });

export const result = Effect.fnUntraced(function* <A>(schema: Schema.Codec<A>, value: unknown) {
  const checked = yield* decode(schema, value);
  const text = yield* Schema.encodeEffect(Schema.fromJsonString(schema))(checked).pipe(
    Effect.mapError((cause) => new ReviewToolError({ message: cause.message, cause })),
  );
  if (text.length > 131072)
    return yield* new ReviewToolError({ message: "Narrow the evidence request" });
  return { output: [{ type: "text", text }] } satisfies ToolExecutionResult;
});
