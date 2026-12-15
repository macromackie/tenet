import { Effect, Schema } from "effect";
import type { Sealed } from "../evidence/index.ts";
import type { Digest } from "../kernel/index.ts";
import { corrupt, decode, encode } from "./errors.ts";

const Parts = Schema.fromJsonString(Schema.Array(Schema.Union([Schema.String, Schema.Natural])));
type Items = readonly { id: Digest }[];

// The seal binds byte order. Substitute only digest strings already available
// from the inventory and evidence, leaving the surrounding JSON untouched.
function dictionary(items: Items, objects: Sealed["objects"]) {
  return [...items.map((item) => item.id), ...objects.keys()].sort();
}

export function packReport({ bytes, manifest, objects }: Sealed) {
  const keys = dictionary(manifest.inventory.items, objects);
  const positions = new Map<string, number>(keys.map((key, i) => [key, i]));
  const parts = bytes.split(/(b3:[a-f0-9]{64})/gu).map((part) => positions.get(part) ?? part);
  return encode(Parts, parts);
}

export const expandReport = Effect.fnUntraced(function* (
  text: string,
  items: Items,
  objects: Sealed["objects"],
) {
  const parts = yield* decode(Parts, text);
  const keys = dictionary(items, objects);
  const bytes: string[] = [];
  for (const part of parts) {
    const value = typeof part === "string" ? part : keys[part];
    if (value === undefined) return yield* corrupt("Unknown report digest");
    bytes.push(value);
  }
  return bytes.join("");
});
