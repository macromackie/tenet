import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { Schema } from "effect";

export const Digest = Schema.TemplateLiteral(["b3:", Schema.String]).check(
  Schema.isPattern(/^b3:[0-9a-f]{64}$/),
);
export type Digest = typeof Digest.Type;
export const isDigest = Schema.is(Digest);
export const Json = Schema.Json;
export type Json = Schema.Json;

const utf8 = new TextEncoder();
const encode = Schema.encodeSync(Json.check(Schema.makeFilter(jsonKeys)));

export function hashBytes(bytes: Uint8Array): Digest {
  return `b3:${bytesToHex(blake3(bytes))}`;
}

function isArray(value: Json): value is Schema.JsonArray {
  return Array.isArray(value);
}

function jsonKeys(value: Json): boolean {
  if (!value || typeof value !== "object") return true;
  if (Object.getOwnPropertySymbols(value).length) return false;
  if (isArray(value)) return Object.keys(value).length === value.length && value.every(jsonKeys);
  return Object.values(value).every(jsonKeys);
}

function canonical(value: Json): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (isArray(value)) return `[${value.map(canonical).join(",")}]`;

  // JSON.stringify would reorder integer-like keys even after sorting.
  const fields = Object.entries(value)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`);
  return `{${fields.join(",")}}`;
}

export function fingerprint(value: Json): Digest {
  return hashBytes(utf8.encode(canonical(encode(value))));
}
