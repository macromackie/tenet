import { copyJson, isJsonValue, type JsonValue } from "@earendil-works/chord/json";
import { Schema } from "effect";
import { ChecklistDoc, StoredChecklist, archivedChecklist } from "../check/index.ts";

const strict = { onExcessProperty: "error" } as const;
const decode = Schema.decodeUnknownSync(ChecklistDoc, strict);

function unpack(value: unknown) {
  if (typeof value !== "string") return value;
  const raw = Bun.zstdDecompressSync(Buffer.from(value, "base64"));
  return Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(raw.toString("utf8"));
}

export function detached(value: unknown) {
  return decode(unpack(value));
}
export function archivedState(value: unknown) {
  return archivedChecklist(Schema.decodeUnknownSync(StoredChecklist, strict)(unpack(value)));
}

export function encodeState(doc: ChecklistDoc) {
  return checked(decode(doc));
}

const json = Schema.declare<JsonValue>(isJsonValue);
const checked = Schema.decodeUnknownSync(json);
const legacy = Schema.Struct({
  linkVersion: Schema.optionalKey(Schema.Literal(2)),
  state: json,
  packet: Schema.NullOr(Schema.String),
  root: Schema.NullOr(Schema.Natural),
  answer: Schema.NullOr(Schema.Natural),
  reminder: Schema.Boolean,
  assignments: Schema.Record(
    Schema.String,
    Schema.Struct({ input: Schema.String, digest: Schema.String }),
  ),
  calls: Schema.Record(Schema.String, json),
});
export const legacyState = Schema.decodeUnknownSync(legacy, strict);

function array({
  old,
  next,
  previous,
}: {
  old: JsonValue[];
  next: JsonValue[];
  previous: unknown;
}) {
  let i = 0;
  for (const item of next) {
    if (i >= old.length) old.push(copyJson(item));
    else if (!Array.isArray(previous) || previous[i] !== item) {
      const value = update(old[i], item);
      if (old[i] !== value) old[i] = value;
    }
    i++;
  }
  if (i < old.length) old.splice(i);
  return old;
}

function update(old: JsonValue | undefined, next: JsonValue, previous?: unknown): JsonValue {
  if (old === next || !next || typeof next !== "object") return next;
  if (!old || typeof old !== "object") return copyJson(next);
  if (Array.isArray(old))
    return Array.isArray(next) ? array({ old, next, previous }) : copyJson(next);
  if (Array.isArray(next)) return copyJson(next);
  return fields(old, next);
}
function fields(
  old: Record<string, JsonValue>,
  next: Record<string, JsonValue>,
  previous?: Readonly<Record<string, unknown>>,
) {
  for (const key of Object.keys(old)) if (!Object.hasOwn(next, key)) delete old[key];
  for (const [key, item] of Object.entries(next)) {
    const before = previous?.[key];
    if (previous && before === item) continue;
    const value = update(old[key], item, before);
    if (old[key] !== value) old[key] = value;
  }
  return old;
}

export function writeState(draft: { state: JsonValue }, doc: ChecklistDoc) {
  const next = encodeState(doc);
  const state = update(draft.state, next);
  if (state !== draft.state) draft.state = state;
}

// Only the active transaction owns both the draft and its detached pre-reduction state.
export function writeReduction({
  draft,
  previous,
  doc,
}: {
  draft: { state: JsonValue };
  previous: ChecklistDoc;
  doc: ChecklistDoc;
}) {
  const old = draft.state;
  const next = checked(doc);
  if (!old || typeof old !== "object" || Array.isArray(old)) return writeState(draft, doc);
  if (!next || typeof next !== "object" || Array.isArray(next)) return writeState(draft, doc);
  fields(old, next, previous);
}
