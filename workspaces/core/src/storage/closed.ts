import { Schema, Struct } from "effect";
import { isDeepStrictEqual } from "node:util";
import { Publication, ChecklistDoc, bytes } from "../check/index.ts";
import { immutable } from "./verified.ts";

type Closed = Pick<Publication, "entries" | "doc">;
const closed = Schema.Struct(Struct.pick(Publication.fields, ["entries", "doc"]));
const remaining = Schema.Struct(Struct.omit(Publication.fields, ["entries", "doc"]));
const timing = Schema.Struct({ timings: ChecklistDoc.fields.timings });
const strict = { onExcessProperty: "error" } as const;

export function prepareClosed(value: Closed) {
  const { doc, entries } = immutable(Schema.encodeSync(closed, strict)(value));
  const fields = new Map<string, Uint8Array>();
  for (const [key, field] of Object.entries(doc))
    if (key !== "timings") fields.set(key, bytes(field));
  const links = bytes(entries);

  // Only final timings are still outstanding after the session closes.
  function complete(input: Publication) {
    const { doc: current, entries: linksNow, ...rest } = input;
    if (!isDeepStrictEqual(entries, linksNow)) return;
    const body = Struct.omit(current, ["timings"]);
    const original = Struct.omit(doc, ["timings"]);
    if (!isDeepStrictEqual(original, body)) return;
    const timed = Schema.encodeSync(timing, strict)(Struct.pick(current, ["timings"]));
    return {
      ...Schema.encodeSync(remaining, strict)(rest),
      entries,
      doc: { ...original, ...timed },
    };
  }
  return { complete, fields, links };
}
export type Prepared = ReturnType<typeof prepareClosed>;

export function validated(value: Publication, prepared?: Prepared) {
  const publication = prepared?.complete(value);
  if (publication && prepared)
    return { publication, fields: prepared.fields, links: prepared.links };
  const checked = Schema.encodeSync(Publication, strict)(value);
  return { publication: checked, fields: undefined, links: bytes(checked.entries) };
}
