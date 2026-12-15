import { Effect, Schema } from "effect";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import type { ImportEdge } from "./index.ts";
import { contents } from "./source.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json));

const data = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  path: string,
  gaps: string[],
) {
  const text = yield* contents(view, read, path, gaps);
  if (text === null) return;
  return yield* decode(text).pipe(
    Effect.catch(() => {
      gaps.push(path + ": invalid JSON");
      return Effect.succeed(undefined);
    }),
  );
});

export const validateImport = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  edge: ImportEdge,
  gaps: string[],
) {
  const { to, kind, specifier } = edge;
  if (!to?.endsWith(".json")) {
    if (specifier.endsWith(".json") && edge.external)
      gaps.push(edge.path + ": unresolved import " + specifier);
    return;
  }
  if (kind === "dynamic" || kind === "require") {
    gaps.push(edge.path + ":" + edge.line + " non-static JSON import " + specifier);
    return;
  }
  yield* data(view, read, to, gaps);
});

const arrayMethods = new Set([
  "map",
  "filter",
  "find",
  "some",
  "every",
  "reduce",
  "forEach",
  "join",
  "at",
]);
const stringMethods = new Set(["trim", "split", "replace", "startsWith", "endsWith"]);
const sharedMethods = new Set(["slice", "includes", "indexOf", "lastIndexOf"]);

// Only a method on a proven data receiver can be invoked without a code origin.
export const dataMethod = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  path: string,
  symbol: string,
) {
  const parts = symbol.split(".");
  if (parts[0] === "default") parts.shift();
  const method = parts.pop();
  if (!method) return false;
  let value: Schema.Json | undefined = yield* data(view, read, path, []);
  for (const key of parts) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return false;
    value = Object.entries<Schema.Json>(value).find(([name]) => name === key)?.[1];
  }
  return knownMethod(value, method);
});

function knownMethod(value: Schema.Json | undefined, method: string) {
  if (typeof value === "string") return stringMethods.has(method) || sharedMethods.has(method);
  return Array.isArray(value) && (arrayMethods.has(method) || sharedMethods.has(method));
}
