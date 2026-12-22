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

// Receipt and archive bytes follow JSON.stringify's integer-key ordering.
export function jsonBytes(value: Json): Uint8Array {
  return utf8.encode(
    JSON.stringify(value, (key, item: unknown) => {
      void key;
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      return Object.fromEntries(
        Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    }),
  );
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

type Write = (fragment: string) => void;
const chunkSize = 8192;

function quoted(text: string, write: Write) {
  if (text.length <= chunkSize) return write(JSON.stringify(text));
  write('"');
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + chunkSize, text.length);
    // Splitting a surrogate pair would escape both halves and change the digest.
    if (/[\uD800-\uDBFF]/u.test(text.charAt(end - 1)) && /[\uDC00-\uDFFF]/u.test(text.charAt(end)))
      end++;
    write(JSON.stringify(text.slice(start, end)).slice(1, -1));
    start = end;
  }
  write('"');
}

function canonical(value: Json, write: Write): void {
  if (typeof value === "string") return quoted(value, write);
  if (value === null || typeof value !== "object") return write(JSON.stringify(value));
  let separator = "";
  if (isArray(value)) {
    write("[");
    for (const item of value) {
      write(separator);
      canonical(item, write);
      separator = ",";
    }
    return write("]");
  }
  write("{");
  // JSON.stringify would reorder integer-like keys even after sorting.
  for (const [key, item] of Object.entries(value).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    write(separator);
    quoted(key, write);
    write(":");
    canonical(item, write);
    separator = ",";
  }
  write("}");
}

export function fingerprint(value: Json): Digest {
  const hash = blake3.create();
  let buffer = "";
  canonical(encode(value), (fragment) => {
    buffer += fragment;
    if (buffer.length >= chunkSize) {
      hash.update(utf8.encode(buffer));
      buffer = "";
    }
  });
  if (buffer) hash.update(utf8.encode(buffer));
  return `b3:${bytesToHex(hash.digest())}`;
}
