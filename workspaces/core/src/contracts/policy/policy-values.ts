import { Effect, Schema, SchemaGetter } from "effect";
import { invalid, type ContractValidationError } from "./errors.ts";

export const Text = Schema.String.check(
  Schema.makeFilter(
    (s) =>
      (s.trim().length > 0 && s.isWellFormed() && !s.includes("\0")) || "Expected nonempty text",
  ),
);
export const Argv = Schema.NonEmptyArray(Text);
export type Argv = typeof Argv.Type;
export const ClauseId = Text.check(Schema.isPattern(/^[^#\s]+#[a-z0-9][a-z0-9-]*$/u));
export const Predecessors = Schema.Array(ClauseId).check(Schema.isMinLength(1), Schema.isUnique());
export const ContractId = Text.check(Schema.isPattern(/^[^#\s]+$/u));

function normalize(path: string) {
  return path
    .split("/")
    .filter((part) => part && part !== ".")
    .join("/");
}

export const Relative = Text.check(
  Schema.makeFilter((path) => {
    const unsafe = path.split("/").some((part) => ["..", ".git", ".tenet"].includes(part));
    const file = normalize(path);
    return (
      (!unsafe && !/^\/|\\/u.test(path) && file.length > 0 && !/^[A-Za-z]:/u.test(file)) ||
      "Invalid relative path"
    );
  }),
).pipe(
  Schema.decode({
    decode: SchemaGetter.transform(normalize),
    encode: SchemaGetter.transform(normalize),
  }),
);

export function validGlob(pattern: string) {
  if (pattern.includes("{}")) return false;
  let braces = 0;
  for (let i = 0; i < pattern.length; i++) {
    const token = pattern[i];
    if (token === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end < 0 || !pattern.slice(i + 1, end).replace(/^[!^]/u, "")) return false;
      i = end;
    } else if (token === "]") return false;
    else if (token === "{") braces++;
    else if (token === "}") {
      if (!braces) return false;
      braces--;
    }
  }
  return braces === 0;
}

export const Root = Schema.Union([Schema.Literal(""), Relative]);

export function decode<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError((cause) => invalid(cause.message, cause)),
  );
}

export function encode<A>(schema: Schema.Codec<A, A>, value: A) {
  return Schema.encodeEffect(schema, { onExcessProperty: "error" })(value).pipe(
    Effect.mapError((cause) => invalid(cause.message, cause)),
  );
}

export function distinctIds(values: readonly { id: string }[]) {
  return new Set(values.map((item) => item.id)).size === values.length || "Duplicate id";
}

export function unique(
  seen: Set<string>,
  key: string,
  label: string,
): Effect.Effect<void, ContractValidationError> {
  if (seen.has(key)) return invalid(`Duplicate ${label} ${key}`);
  seen.add(key);
  return Effect.void;
}

export function compare(left: string, right: string) {
  return left < right ? -1 : Number(left > right);
}

export function sortedText(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))].sort();
}
