import { Effect, Schema } from "effect";
import { decode, problem, SearchSpec } from "../../check/index.ts";
import { Path } from "../../snapshot/index.ts";
import { ClaimRef, Policy, Read, ReadObject, Search } from "../journal/protocol.ts";
import { redact } from "../journal/review-errors.ts";

const { side, startLine, endLine, from } = ReadObject.fields;
const slice = { claim: ClaimRef, path: Path, side };
const item = Schema.Union([
  Schema.Struct({ ...slice, kind: Schema.Literal("file"), startLine, endLine }),
  Schema.Struct({ ...slice, kind: Schema.Literal("diff"), from }),
]);
const items = Schema.NonEmptyArray(item).check(Schema.isMaxLength(8), Schema.isUnique());
const Batch = Schema.Struct({ items });
export type ReadBatch = typeof Batch.Type;
export const ReadTool = Schema.Struct({
  ...ReadObject.fields,
  kind: Schema.optionalKey(ReadObject.fields.kind),
  claim: Schema.optionalKey(ClaimRef),
  items: Schema.optionalKey(items),
});

export const request = Effect.fnUntraced(function* ({ name, raw }: { name: string; raw: unknown }) {
  if (name === "search") return { kind: "search" as const, ...(yield* decode(Search, raw)) };
  if (name === "policy") return { kind: "policy" as const, ...(yield* decode(Policy, raw)) };
  if (typeof raw === "object" && raw && "items" in raw) return yield* decode(Batch, raw);
  return yield* decode(Read, raw);
});
export const searchSpec = Effect.fnUntraced(function* (input: typeof Search.Type) {
  const { terms, ...single } = input;
  const [term, ...alternatives] = terms ?? [single.term];
  if (!term || [term, ...alternatives].some((t) => redact(t) !== t))
    return yield* problem("Sensitive pattern");
  const request = { ...single, term, ...(alternatives.length ? { alternatives } : {}) };
  const spec = yield* Schema.decodeUnknownEffect(SearchSpec)(request).pipe(
    Effect.mapError(() => problem("Invalid search")),
  );
  return spec;
});
